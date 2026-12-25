import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { AccountState, AppKeyProblem, SignInProblem } from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { links } from '../../shared/links'
import { texts } from '../../shared/texts'
import { App } from './App'
import { installFakeApi, SIGNED_IN } from './testing/fake-api'

const { key, signIn, password } = texts.account

function setup(state: AccountState, api: Partial<TekaApi<File>> = {}) {
  const main = installFakeApi({ accountState: () => Promise.resolve(state), ...api })
  render(<App />)
  return main
}

const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name })
const action = () => vi.fn(() => Promise.resolve())

afterEach(cleanup)

describe('the app key', () => {
  const start: AccountState = { step: 'key', problem: null }

  async function fill() {
    await userEvent.type(await screen.findByLabelText(key.id), '1234567')
    await userEvent.type(screen.getByLabelText(key.hash), 'abc')
    await userEvent.click(await button(key.save))
  }

  test('the first launch explains where to get it', async () => {
    setup(start)
    expect(await screen.findByRole('heading', { name: key.title })).toBeTruthy()
    expect(screen.getByRole('link', { name: key.open }).getAttribute('href')).toBe(
      links.telegramApps,
    )
    expect((await button(key.save)).disabled).toBe(true)
  })

  test('once it is saved, the window has it no more', async () => {
    const saveAppKey = action()
    const main = setup(start, { saveAppKey })
    await fill()
    expect(saveAppKey).toHaveBeenCalledExactlyOnceWith('1234567', 'abc')
    main.changeAccount({ step: 'connecting', signingIn: true })
    expect(screen.getByRole('status').textContent).toBe(texts.account.connecting)
    expect(screen.queryByDisplayValue('abc')).toBeNull()
  })

  test.each<AppKeyProblem>(['bad-id', 'bad-hash', 'no-encryption', 'unreadable', 'rejected'])(
    'the problem "%s" is explained and the typed text stays',
    async (problem) => {
      const main = setup(start, { saveAppKey: action() })
      await fill()
      main.changeAccount({ step: 'key', problem })
      expect((await screen.findByRole('alert')).textContent).toBe(key.problems[problem])
      expect(screen.getByDisplayValue('1234567')).toBeTruthy()
    },
  )

  test('Telegram can wait: the plan works without it', async () => {
    setup(start)
    await userEvent.click(await button(texts.account.later))
    expect(await screen.findByRole('heading', { name: texts.folder.emptyTitle })).toBeTruthy()
    await userEvent.click(await button(texts.account.connect))
    expect(await screen.findByRole('heading', { name: key.title })).toBeTruthy()
  })
})

describe('the sign-in', () => {
  const signedOut: AccountState = { step: 'signed-out', problem: null }

  test('from the button through the QR code to the account', async () => {
    const askSignIn = action()
    const main = setup(signedOut, { signIn: askSignIn })
    await userEvent.click(await button(signIn.start))
    expect(askSignIn).toHaveBeenCalledOnce()
    main.changeAccount({ step: 'qr', code: { size: 21, path: 'M4 4h1v1h-1z' } })
    const image = screen.getByRole('img', { name: signIn.qrLabel })
    expect(image.getAttribute('viewBox')).toBe('0 0 21 21')
    expect(image.querySelector('path')?.getAttribute('d')).toBe('M4 4h1v1h-1z')
    main.changeAccount(SIGNED_IN)
    expect(screen.getByText('Telegram: Оля')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
  })

  test.each<SignInProblem>(['ended', 'too-many', 'failed'])(
    'the problem "%s" is explained',
    async (problem) => {
      setup({ step: 'signed-out', problem })
      expect((await screen.findByRole('alert')).textContent).toBe(signIn.problems[problem])
      expect(await button(signIn.start)).toBeTruthy()
    },
  )

  test('it can be cancelled, and the key can be changed', async () => {
    const cancelSignIn = action()
    const changeAppKey = action()
    const main = setup({ step: 'connecting', signingIn: true }, { cancelSignIn, changeAppKey })
    await userEvent.click(await button(texts.account.cancel))
    expect(cancelSignIn).toHaveBeenCalledOnce()
    main.changeAccount(signedOut)
    await userEvent.click(await button(key.change))
    expect(changeAppKey).toHaveBeenCalledOnce()
  })

  test('the second password is sent once and leaves the field', async () => {
    const sendPassword = action()
    const step = { step: 'password', hint: 'кіт', wrong: false, checking: false } as const
    const main = setup(step, { sendPassword })
    const field = await screen.findByLabelText<HTMLInputElement>(password.label)
    expect(field.type).toBe('password')
    expect(screen.getByText(password.hint('кіт'))).toBeTruthy()
    await userEvent.type(field, 'secret{Enter}')
    expect(sendPassword).toHaveBeenCalledExactlyOnceWith('secret')
    expect(field.value).toBe('')
    main.changeAccount({ ...step, checking: true })
    expect((await button(password.checking)).disabled).toBe(true)
    main.changeAccount({ ...step, wrong: true })
    expect(screen.getByRole('alert').textContent).toBe(password.wrong)
  })
})

describe('a working account', () => {
  test('a saved session does not take the window away while it connects', async () => {
    const main = setup({ step: 'connecting', signingIn: false })
    expect(await screen.findByRole('heading', { name: texts.folder.emptyTitle })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(texts.account.connecting)
    main.changeAccount(SIGNED_IN)
    expect(screen.getByText('Telegram: Оля')).toBeTruthy()
  })

  test('a sign-out that Telegram did not confirm is not hidden', async () => {
    setup(SIGNED_IN, { signOut: () => Promise.resolve(false) })
    await userEvent.click(await button(texts.account.signOut))
    expect((await screen.findByRole('alert')).textContent).toBe(texts.account.signOutFailed)
    expect(screen.getByText('Telegram: Оля')).toBeTruthy()
  })

  test('an event that came before the first answer is not lost', async () => {
    const first = Promise.withResolvers<AccountState>()
    const main = installFakeApi({ accountState: () => first.promise })
    render(<App />)
    main.changeAccount(SIGNED_IN)
    first.resolve({ step: 'connecting', signingIn: false })
    await first.promise
    expect(await screen.findByText('Telegram: Оля')).toBeTruthy()
  })
})
