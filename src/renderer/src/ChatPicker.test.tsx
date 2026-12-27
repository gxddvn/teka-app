import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { TelegramChat } from '../../core/telegram'
import type { ChatListResult, ChatObstacle, ChatResult } from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { uk as texts } from '../../shared/texts/uk'
import { App } from './App'
import { FAMILY_CHAT, installFakeApi } from './testing/fake-api'

const CHATS: TelegramChat[] = [
  FAMILY_CHAT,
  { ...FAMILY_CHAT, id: -1002, title: 'Їжа', hasTopics: false },
  { ...FAMILY_CHAT, id: -1003, title: 'Дача', kind: 'basic-group', hasTopics: false },
]

function setup(api: Partial<TekaApi<File>> = {}) {
  installFakeApi({ listChats: () => Promise.resolve({ ok: true, chats: CHATS }), ...api })
  render(<App />)
}

const openPicker = async () =>
  userEvent.click(await screen.findByRole('button', { name: texts.chat.choose }))

const rows = async () => {
  const list = await screen.findByRole('list', { name: texts.chat.listLabel })
  return within(list)
    .getAllByRole('button')
    .map((row) => [...row.children].map((part) => part.textContent))
}

afterEach(cleanup)

test('shows groups with their kind', async () => {
  setup()
  await openPicker()
  expect(await rows()).toEqual([
    ['Сімейний архів', texts.chat.kinds.withTopics],
    ['Їжа', texts.chat.kinds.supergroup],
    ['Дача', texts.chat.kinds['basic-group']],
  ])
})

test('the search ignores case and the form of letters', async () => {
  setup()
  await openPicker()
  await userEvent.type(await screen.findByRole('searchbox'), 'їЖ'.normalize('NFD'))
  expect(await rows()).toEqual([['Їжа', texts.chat.kinds.supergroup]])
  await userEvent.type(screen.getByRole('searchbox'), 'xyz')
  expect(screen.getByText(texts.chat.nothingFound)).toBeTruthy()
})

test('the picked group is shown on the main screen', async () => {
  const selectChat = vi.fn(() => Promise.resolve<ChatResult>({ ok: true, chat: FAMILY_CHAT }))
  setup({ selectChat })
  await openPicker()
  await userEvent.click(await screen.findByRole('button', { name: /Сімейний архів/ }))
  expect(selectChat).toHaveBeenCalledExactlyOnceWith(FAMILY_CHAT.id)
  const pane = within(await screen.findByRole('region', { name: texts.home.to }))
  expect(await pane.findByText('Сімейний архів')).toBeTruthy()
  expect(pane.getByRole('button', { name: texts.home.change })).toBeTruthy()
})

test('the group of the previous launch is there at once', async () => {
  setup({ selectedChat: () => Promise.resolve({ ok: true, chat: FAMILY_CHAT }) })
  expect(await screen.findByText('Сімейний архів')).toBeTruthy()
})

test('a list that did not load can be asked for again', async () => {
  const listChats = vi
    .fn<() => Promise<ChatListResult>>()
    .mockResolvedValueOnce({ ok: false, problem: 'no-connection' })
    .mockResolvedValueOnce({ ok: true, chats: CHATS })
  setup({ listChats })
  await openPicker()
  expect((await screen.findByRole('alert')).textContent).toBe(texts.chat.problems['no-connection'])
  await userEvent.click(screen.getByRole('button', { name: texts.chat.retry }))
  expect(await rows()).toHaveLength(3)
})

test('an account without groups says so', async () => {
  setup({ listChats: () => Promise.resolve({ ok: true, chats: [] }) })
  await openPicker()
  expect(await screen.findByText(texts.chat.empty)).toBeTruthy()
})

test('when Telegram does not answer about the group, the window offers to ask again', async () => {
  const selectedChat = vi
    .fn<() => Promise<ChatResult>>()
    .mockResolvedValueOnce({ ok: false, problem: 'no-connection' })
    .mockResolvedValueOnce({ ok: true, chat: FAMILY_CHAT })
  setup({ selectedChat })
  expect((await screen.findByRole('alert')).textContent).toBe(texts.chat.problems['no-connection'])
  await userEvent.click(screen.getByRole('button', { name: texts.chat.retry }))
  expect(await screen.findByText('Сімейний архів')).toBeTruthy()
})

test.each<[ChatObstacle, Partial<TelegramChat>]>([
  ['channel', { kind: 'channel', hasTopics: false }],
  ['not-mine', { isMine: false }],
  ['basic-group', { kind: 'basic-group', hasTopics: false }],
  ['topics-off', { hasTopics: false }],
  ['no-topic-rights', { canManageTopics: false }],
  ['no-file-rights', { canSendFiles: false }],
])('tells why the group does not fit: %s', async (obstacle, changes) => {
  const selectedChat = vi
    .fn<() => Promise<ChatResult>>()
    .mockResolvedValueOnce({ ok: true, chat: { ...FAMILY_CHAT, ...changes } })
    .mockResolvedValueOnce({ ok: true, chat: FAMILY_CHAT })
  setup({ selectedChat })
  expect((await screen.findByRole('alert')).textContent).toBe(texts.chat.obstacles[obstacle])
  // The owner fixes it in Telegram and comes back.
  await userEvent.click(screen.getByRole('button', { name: texts.chat.checkAgain }))
  expect(await screen.findByText(FAMILY_CHAT.title)).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('every reason has its own text', () => {
  const all = Object.values(texts.chat.obstacles)
  expect(new Set(all).size).toBe(all.length)
})
