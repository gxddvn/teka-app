import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { FolderResult } from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { texts } from '../../shared/texts'
import { App } from './App'
import { installFakeApi } from './testing/fake-api'

const PHOTOS: FolderResult = { ok: true, path: '/Users/me/Фото', name: 'Фото' }
const VIDEOS: FolderResult = { ok: true, path: '/Users/me/Відео', name: 'Відео' }

function setup(api: Partial<TekaApi<File>> = {}) {
  installFakeApi(api)
  render(<App />)
}

function dropItems(...names: string[]) {
  const files = names.map((name) => new File([], name))
  fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files, types: ['Files'] } })
}

afterEach(cleanup)

test('the first launch asks for a folder', async () => {
  setup()
  expect(await screen.findByRole('heading', { name: texts.folder.emptyTitle })).toBeTruthy()
})

test('the button opens a folder', async () => {
  setup({ chooseFolder: () => Promise.resolve(PHOTOS) })
  await userEvent.click(await screen.findByRole('button', { name: texts.folder.choose }))
  expect(await screen.findByRole('heading', { name: 'Фото' })).toBeTruthy()
  expect(screen.getByText('/Users/me/Фото')).toBeTruthy()
})

test('a cancelled dialog changes nothing', async () => {
  setup({ lastFolder: () => Promise.resolve(PHOTOS) })
  await userEvent.click(await screen.findByRole('button', { name: texts.folder.chooseAnother }))
  expect(screen.getByRole('heading', { name: 'Фото' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a dropped folder opens', async () => {
  const openDroppedFolder = vi.fn(() => Promise.resolve(VIDEOS))
  setup({ openDroppedFolder })
  await screen.findByRole('button', { name: texts.folder.choose })
  dropItems('Відео')
  expect(await screen.findByRole('heading', { name: 'Відео' })).toBeTruthy()
  expect(openDroppedFolder).toHaveBeenCalledOnce()
})

test('the folder of the previous launch opens by itself', async () => {
  setup({ lastFolder: () => Promise.resolve(PHOTOS) })
  expect(await screen.findByRole('heading', { name: 'Фото' })).toBeTruthy()
})

test.each(['not-a-folder', 'missing', 'no-access'] as const)(
  'the problem "%s" is explained in words',
  async (problem) => {
    setup({ lastFolder: () => Promise.resolve({ ok: false, path: '/Users/me/x', problem }) })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(texts.folder.problems[problem])
    expect(alert.textContent).toContain('/Users/me/x')
    expect(await screen.findByRole('button', { name: texts.folder.choose })).toBeTruthy()
  },
)

test('a dropped file keeps the open folder, the next good folder clears the error', async () => {
  const openDroppedFolder = vi
    .fn<(file: File) => Promise<FolderResult>>()
    .mockResolvedValueOnce({ ok: false, path: '/a.txt', problem: 'not-a-folder' })
    .mockResolvedValueOnce(VIDEOS)
  setup({ lastFolder: () => Promise.resolve(PHOTOS), openDroppedFolder })
  await screen.findByRole('heading', { name: 'Фото' })
  dropItems('a.txt')
  await screen.findByRole('alert')
  expect(screen.getByRole('heading', { name: 'Фото' })).toBeTruthy()
  dropItems('Відео')
  await screen.findByRole('heading', { name: 'Відео' })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('several items at once are refused', async () => {
  const openDroppedFolder = vi.fn()
  setup({ openDroppedFolder })
  await screen.findByRole('button', { name: texts.folder.choose })
  dropItems('Фото', 'Відео')
  expect((await screen.findByRole('alert')).textContent).toBe(texts.folder.dropOnlyOne)
  expect(openDroppedFolder).not.toHaveBeenCalled()
})

test('an unexpected failure is shown too', async () => {
  setup({ chooseFolder: () => Promise.reject(new Error('boom')) })
  await userEvent.click(await screen.findByRole('button', { name: texts.folder.choose }))
  expect((await screen.findByRole('alert')).textContent).toBe(texts.unexpectedError)
})

test('the version is shown', async () => {
  setup()
  expect(await screen.findByText('Teka 1.0.0')).toBeTruthy()
})
