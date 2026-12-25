import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { AccountState, AppKeyProblem } from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { links } from '../../shared/links'
import { texts } from '../../shared/texts'
import { App } from './App'
import { installFakeApi } from './testing/fake-api'

const key = texts.account.key

function setup(api: Partial<TekaApi<File>> = {}) {
  installFakeApi({ accountState: () => Promise.resolve({ step: 'key', problem: null }), ...api })
  render(<App />)
}

async function fill() {
  await userEvent.type(await screen.findByLabelText(key.id), '1234567')
  await userEvent.type(screen.getByLabelText(key.hash), 'abc')
  await userEvent.click(screen.getByRole('button', { name: key.save }))
}

afterEach(cleanup)

test('the first launch explains where to get the key', async () => {
  setup()
  expect(await screen.findByRole('heading', { name: key.title })).toBeTruthy()
  expect(screen.getByRole('link', { name: key.open }).getAttribute('href')).toBe(links.telegramApps)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: key.save }).disabled).toBe(true)
})

test('a saved key leaves the window', async () => {
  const saveAppKey = vi.fn(() => Promise.resolve<AccountState>({ step: 'signed-out' }))
  setup({ saveAppKey })
  await fill()
  expect(await screen.findByRole('heading', { name: texts.folder.emptyTitle })).toBeTruthy()
  expect(saveAppKey).toHaveBeenCalledExactlyOnceWith('1234567', 'abc')
  expect(screen.queryByDisplayValue('abc')).toBeNull()
})

test.each<AppKeyProblem>(['bad-id', 'bad-hash', 'no-encryption', 'unreadable'])(
  'the problem "%s" is explained and the typed text stays',
  async (problem) => {
    setup({ saveAppKey: () => Promise.resolve({ step: 'key', problem }) })
    await fill()
    expect((await screen.findByRole('alert')).textContent).toBe(key.problems[problem])
    expect(screen.getByDisplayValue('1234567')).toBeTruthy()
  },
)

test('Telegram can wait: the plan works without it', async () => {
  setup()
  await userEvent.click(await screen.findByRole('button', { name: texts.account.later }))
  expect(await screen.findByRole('heading', { name: texts.folder.emptyTitle })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: texts.account.connect }))
  expect(await screen.findByRole('heading', { name: key.title })).toBeTruthy()
})
