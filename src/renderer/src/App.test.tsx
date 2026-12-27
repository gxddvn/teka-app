import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { FolderContents, FolderResult, WorkProblem } from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { uk as texts } from '../../shared/texts/uk'
import { App } from './App'
import { FAMILY_CHAT, installFakeApi, PHOTOS } from './testing/fake-api'

const VIDEOS: FolderResult = { ...PHOTOS, path: '/Users/me/Відео', name: 'Відео' }

function setup(api: Partial<TekaApi<File>> = {}) {
  const main = installFakeApi(api)
  render(<App />)
  return main
}

function dropItems(...names: string[]) {
  const files = names.map((name) => new File([], name))
  fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files, types: ['Files'] } })
}

/** The pane that says where the files come from. */
const from = async () => within(await screen.findByRole('region', { name: texts.home.from }))
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name })
const withFolder = { lastFolder: () => Promise.resolve(PHOTOS) }

afterEach(cleanup)

test('the first launch asks for a folder and a group', async () => {
  setup()
  expect(await screen.findByRole('heading', { name: texts.home.title })).toBeTruthy()
  expect(await screen.findByText(texts.home.noFolder)).toBeTruthy()
  expect(await screen.findByText(texts.chat.none)).toBeTruthy()
  expect((await button(texts.home.start)).disabled).toBe(true)
})

test('the button opens a folder', async () => {
  setup({ chooseFolder: () => Promise.resolve(PHOTOS) })
  await userEvent.click(await button(texts.folder.choose))
  expect(await (await from()).findByText('Фото')).toBeTruthy()
  expect(screen.getByText('/Users/me/Фото')).toBeTruthy()
})

test('a cancelled dialog changes nothing', async () => {
  setup(withFolder)
  await userEvent.click(await (await from()).findByRole('button', { name: texts.home.change }))
  expect((await from()).getByText('Фото')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a dropped folder opens', async () => {
  const openDroppedFolder = vi.fn(() => Promise.resolve(VIDEOS))
  setup({ openDroppedFolder })
  await button(texts.folder.choose)
  dropItems('Відео')
  expect(await (await from()).findByText('Відео')).toBeTruthy()
  expect(openDroppedFolder).toHaveBeenCalledOnce()
})

test.each(['not-a-folder', 'missing', 'no-access'] as const)(
  'the problem "%s" is explained in words',
  async (problem) => {
    setup({ lastFolder: () => Promise.resolve({ ok: false, path: '/Users/me/x', problem }) })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(texts.folder.problems[problem])
    expect(alert.textContent).toContain('/Users/me/x')
    expect(await button(texts.folder.choose)).toBeTruthy()
  },
)

test('a dropped file keeps the open folder, the next good folder clears the error', async () => {
  const openDroppedFolder = vi
    .fn<(file: File) => Promise<FolderResult>>()
    .mockResolvedValueOnce({ ok: false, path: '/a.txt', problem: 'not-a-folder' })
    .mockResolvedValueOnce(VIDEOS)
  setup({ ...withFolder, openDroppedFolder })
  await (await from()).findByText('Фото')
  dropItems('a.txt')
  await screen.findByRole('alert')
  expect((await from()).getByText('Фото')).toBeTruthy()
  dropItems('Відео')
  await (await from()).findByText('Відео')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('several items at once are refused', async () => {
  const openDroppedFolder = vi.fn()
  setup({ openDroppedFolder })
  await button(texts.folder.choose)
  dropItems('Фото', 'Відео')
  expect((await screen.findByRole('alert')).textContent).toBe(texts.folder.dropOnlyOne)
  expect(openDroppedFolder).not.toHaveBeenCalled()
})

test('an unexpected failure is shown too', async () => {
  setup({ chooseFolder: () => Promise.reject(new Error('boom')) })
  await userEvent.click(await button(texts.folder.choose))
  expect((await screen.findByRole('alert')).textContent).toBe(texts.unexpectedError)
})

test('the version is shown', async () => {
  setup()
  expect(await screen.findByText('Teka 1.0.0')).toBeTruthy()
})

test('the log can be opened from the first screen', async () => {
  const showLog = vi.fn(() => Promise.resolve())
  setup({ showLog })
  await userEvent.click(await button(texts.log))
  expect(showLog).toHaveBeenCalledOnce()
})

test.each<[FolderContents, string]>([
  [{ archives: 2, folders: 1, files: 0 }, '2 архіви й 1 папка чекають'],
  [{ archives: 1, folders: 0, files: 0 }, '1 архів чекає'],
  [{ archives: 5, folders: 2, files: 21 }, '5 архівів, 2 папки й 21 файл чекають'],
  [{ archives: 0, folders: 0, files: 0 }, texts.home.nothingWaits],
])('says what waits in the folder: %j', async (contents, expected) => {
  setup({ lastFolder: () => Promise.resolve({ ...PHOTOS, contents }) })
  expect(await screen.findByText(expected)).toBeTruthy()
})

test('the folder is looked at again when the owner comes back to the window', async () => {
  const lastFolder = vi
    .fn<() => Promise<FolderResult>>()
    .mockResolvedValueOnce({ ...PHOTOS, contents: { archives: 0, folders: 0, files: 0 } })
    .mockResolvedValue(PHOTOS)
  setup({ lastFolder })
  await screen.findByText(texts.home.nothingWaits)
  fireEvent.focus(window)
  expect(await screen.findByText('2 архіви й 1 папка чекають')).toBeTruthy()
})

describe('an upload that was not finished', () => {
  const OTHER = -2001
  const unfinished = { chatId: OTHER, chatTitle: 'Дача', fileCount: 5, sentFiles: 2 }
  const ready = {
    ...withFolder,
    selectedChat: () => Promise.resolve({ ok: true as const, chat: FAMILY_CHAT }),
    unfinishedUpload: () => Promise.resolve(unfinished),
  }
  const pane = async () =>
    (await screen.findByRole('region', { name: texts.home.unfinished })).textContent

  test('is shown, and one button goes on with it in its own group', async () => {
    const goOn = vi.fn(() => Promise.resolve())
    const selectChat = vi.fn(() => new Promise<never>(() => undefined))
    setup({ ...ready, goOn, selectChat })
    expect(await pane()).toContain('Дача')
    expect(await pane()).toContain('Лишилося надіслати 3 файли, ще 2 уже в Telegram')
    expect(screen.getByText(texts.home.remembers)).toBeTruthy()
    const button = screen.getByRole<HTMLButtonElement>('button', { name: texts.home.goOn })
    await waitFor(() => expect(button.disabled).toBe(false))
    await userEvent.click(button)
    expect(goOn).toHaveBeenCalledOnce()
    expect(selectChat).toHaveBeenCalledExactlyOnceWith(OTHER)
  })

  test('does not choose the same group twice', async () => {
    const goOn = vi.fn(() => Promise.resolve())
    const selectChat = vi.fn()
    const same = { ...unfinished, chatId: FAMILY_CHAT.id, chatTitle: null, sentFiles: 5 }
    setup({ ...ready, goOn, selectChat, unfinishedUpload: () => Promise.resolve(same) })
    expect(await pane()).toContain(`${texts.home.unfinishedInGroup}Усе вже в Telegram`)
    await userEvent.click(await button(texts.home.goOn))
    expect(goOn).toHaveBeenCalledOnce()
    expect(selectChat).not.toHaveBeenCalled()
  })

  test('is not mentioned when there is none or when nobody can tell', async () => {
    const unfinishedUpload = vi.fn(() => Promise.reject(new Error('boom')))
    setup({ ...ready, unfinishedUpload })
    await waitFor(() => expect(unfinishedUpload).toHaveBeenCalled())
    expect(await screen.findByText(texts.home.safe)).toBeTruthy()
    expect(screen.queryByRole('button', { name: texts.home.goOn })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('the start', () => {
  const ready = {
    ...withFolder,
    selectedChat: () => Promise.resolve({ ok: true as const, chat: FAMILY_CHAT }),
  }

  test('is possible with a folder and a group', async () => {
    const prepare = vi.fn(() => Promise.resolve())
    setup({ ...ready, prepare })
    const start = await button(texts.home.start)
    await waitFor(() => expect(start.disabled).toBe(false))
    await userEvent.click(start)
    expect(prepare).toHaveBeenCalledExactlyOnceWith(FAMILY_CHAT.id)
  })

  test.each<[string, Partial<TekaApi<File>>]>([
    ['the group', { selectedChat: () => Promise.resolve({ ok: true, chat: null }) }],
    [
      'topics in the group',
      {
        selectedChat: () =>
          Promise.resolve({ ok: true, chat: { ...FAMILY_CHAT, hasTopics: false } }),
      },
    ],
    [
      'anything to send',
      {
        lastFolder: () =>
          Promise.resolve({ ...PHOTOS, contents: { archives: 0, folders: 0, files: 0 } }),
      },
    ],
  ])('is impossible without %s', async (_what, api) => {
    setup({ ...ready, ...api })
    await (await from()).findByText('Фото')
    await waitFor(() => expect(screen.queryByText(texts.chat.loading)).toBeNull())
    expect((await button(texts.home.start)).disabled).toBe(true)
  })

  test.each<WorkProblem>(['read-only', 'failed'])(
    'the problem "%s" brings back with an explanation',
    async (problem) => {
      const { changeWork } = setup(ready)
      await button(texts.home.start)
      changeWork({
        step: 'preparing',
        progress: { stage: 'scanning', archive: null, size: 0, bytesDone: 0 },
      })
      expect(screen.queryByRole('button', { name: texts.home.start })).toBeNull()
      changeWork({ step: 'idle', problem })
      expect((await screen.findByRole('alert')).textContent).toBe(texts.home.problems[problem])
    },
  )
})
