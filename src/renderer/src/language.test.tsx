import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { Language } from '../../shared/language'
import { en } from '../../shared/texts/en'
import { uk } from '../../shared/texts/uk'
import { App } from './App'
import { LanguageProvider } from './language'
import { FAMILY_CHAT, installFakeApi, PHOTOS } from './testing/fake-api'

afterEach(cleanup)

function renderApp(api: Parameters<typeof installFakeApi>[0] = {}) {
  const setLanguage = vi.fn(() => Promise.resolve())
  const main = installFakeApi({ setLanguage, ...api })
  render(
    <LanguageProvider>
      <App />
    </LanguageProvider>,
  )
  return { ...main, setLanguage }
}

const button = (name: string) => screen.findByRole('button', { name })

test('the window begins in the language that main tells, not in another one', async () => {
  let tell: (language: Language) => void = () => undefined
  renderApp({ language: () => new Promise((resolve) => (tell = resolve)) })
  expect(document.body.textContent).toBe('')
  tell('en')
  await screen.findByRole('heading', { name: en.home.title })
  expect(document.documentElement.lang).toBe('en')
})

test('a click changes everything on the screen and back, and main hears about it', async () => {
  const { setLanguage } = renderApp({
    lastFolder: () => Promise.resolve(PHOTOS),
    selectedChat: () => Promise.resolve({ ok: true, chat: FAMILY_CHAT }),
  })
  await screen.findByRole('heading', { name: uk.home.title })
  await screen.findByText(uk.home.waiting(PHOTOS.contents))

  await userEvent.click(await button('English'))
  await screen.findByRole('heading', { name: en.home.title })
  expect(setLanguage).toHaveBeenLastCalledWith('en')
  expect(document.documentElement.lang).toBe('en')
  expect((await button('English')).getAttribute('aria-pressed')).toBe('true')
  // Only the owner's own names and the other language on its button stay in Ukrainian.
  const left = document.body.textContent
    .replace(uk.languageName, '')
    .replaceAll(PHOTOS.name, '')
    .replace(FAMILY_CHAT.title, '')
    .replace('Оля', '')
  expect(left).not.toMatch(/\p{Script=Cyrillic}/u)

  await userEvent.click(await button('Українська'))
  await screen.findByRole('heading', { name: uk.home.title })
  expect(setLanguage).toHaveBeenLastCalledWith('uk')
})

test('a trouble that is on the screen already speaks the new language too', async () => {
  renderApp({
    lastFolder: () => Promise.resolve({ ok: false, path: '/a', problem: 'missing' }),
    selectedChat: () => Promise.resolve({ ok: false, problem: 'no-connection' }),
    signOut: () => Promise.resolve(false),
  })
  await userEvent.click(await button(uk.account.signOut))
  await screen.findByText(uk.account.signOutFailed)
  await screen.findByText(uk.folder.problems.missing)
  await screen.findByText(uk.chat.problems['no-connection'])

  await userEvent.click(await button('English'))
  await screen.findByText(en.account.signOutFailed)
  await screen.findByText(en.folder.problems.missing)
  await screen.findByText(en.chat.problems['no-connection'])
})

test('what the owner has typed stays when the language changes', async () => {
  renderApp({ accountState: () => Promise.resolve({ step: 'key', problem: null }) })
  await userEvent.type(await screen.findByLabelText('api_id'), '123')
  await userEvent.click(await button('English'))
  await screen.findByRole('heading', { name: en.account.key.title })
  expect(screen.getByLabelText<HTMLInputElement>('api_id').value).toBe('123')
})

test('the language can be changed while files are being sent', async () => {
  const { changeWork } = renderApp()
  await screen.findByRole('heading', { name: uk.home.title })
  changeWork({
    step: 'moving',
    sources: [],
    progress: {
      fileCount: 3,
      size: 30,
      done: { files: 1, bytes: 10 },
      topics: [],
      sources: [],
      current: null,
      wait: null,
      pace: null,
    },
    isPaused: false,
  })
  await screen.findByRole('heading', { name: uk.moving.title })
  await userEvent.click(await button('English'))
  await screen.findByRole('heading', { name: en.moving.title })
  await screen.findByText('1 of 3 files')
})

test('the choice does not change when main has not taken it', async () => {
  renderApp({ setLanguage: () => Promise.reject(new Error('refused')) })
  const group = await screen.findByRole('group', { name: uk.language })
  await userEvent.click(within(group).getByRole('button', { name: 'English' }))
  await waitFor(() => screen.getByRole('heading', { name: uk.home.title }))
})
