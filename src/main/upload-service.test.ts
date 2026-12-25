import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { planFolder } from '../core/plan-folder'
import { FloodWaitError, SignedOutError } from '../core/telegram'
import type { UploadState } from '../core/types'
import { uploadRules } from '../core/upload-rules'
import { FakeTelegram } from '../testing/fake-telegram'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { UploadService, type UploadServiceDeps } from './upload-service'

async function setup(deps: Partial<UploadServiceDeps> = {}) {
  const dir = await makeTempDir()
  await writeTree(dir, {
    'temp/': '',
    'root/Фото/1.jpg': '1',
    'root/Фото/Море/2.txt': '22',
    'root/3.txt': '333',
  })
  const plan = await planFolder({ path: join(dir, 'root'), name: 'Архів' }, uploadRules())
  const telegram = new FakeTelegram()
  const chat = telegram.addChat()
  const states: UploadState[] = []
  const errors: unknown[] = []
  const uploads = new UploadService({
    account: {
      use: async (work) => {
        try {
          return await work(telegram)
        } catch (error) {
          errors.push(error)
          throw error
        }
      },
    },
    shownPlan: () => plan,
    tempRoot: join(dir, 'temp'),
    makePreview: () => Promise.resolve(new Uint8Array([1])),
    makeThumbnail: () => Promise.resolve(null),
    pause: () => Promise.resolve(),
    onChange: (state) => states.push(state),
    log: () => undefined,
    ...deps,
  })
  const finished = () => vi.waitFor(() => expect(uploads.state().step).toBe('finished'))
  return { dir, telegram, chat, states, errors, uploads, finished }
}

test('sends the whole plan and keeps the report until it is read', async () => {
  const { uploads, telegram, chat, states, finished } = await setup()
  uploads.start(chat.id)
  expect(uploads.isRunning()).toBe(true)
  await finished()
  expect(uploads.state()).toEqual({
    step: 'finished',
    progress: {
      fileCount: 3,
      size: 6,
      filesDone: 3,
      bytesDone: 6,
      current: null,
      wait: null,
    },
    report: {
      sentFiles: 3,
      failed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: null,
    },
  })
  expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(4)
  expect(states[0]).toMatchObject({ step: 'running' })
  expect(states.at(-1)).toEqual(uploads.state())
  uploads.closeReport()
  expect(uploads.state()).toEqual({ step: 'idle' })
  expect(states.at(-1)).toEqual({ step: 'idle' })
})

test('every message gets its own random number', async () => {
  const { uploads, telegram, chat, finished } = await setup()
  uploads.start(chat.id)
  await finished()
  const numbers = ['Архів', 'Фото'].flatMap((title) =>
    telegram.messagesIn(chat.id, title).map(({ randomId }) => randomId),
  )
  expect(new Set(numbers).size).toBe(5)
})

test('a second start does not make a second upload', async () => {
  const { uploads, telegram, chat, finished } = await setup()
  uploads.start(chat.id)
  uploads.start(chat.id)
  await finished()
  expect(telegram.messagesIn(chat.id, 'Архів')).toHaveLength(1)
})

test('nothing starts without a plan', async () => {
  const { uploads, telegram, chat } = await setup({ shownPlan: () => null })
  uploads.start(chat.id)
  expect(uploads.state()).toEqual({ step: 'idle' })
  expect(telegram.calls).toEqual([])
})

test('a group that does not fit any more stops the start and says why', async () => {
  const { uploads, telegram, chat, finished } = await setup()
  telegram.updateChat(chat.id, { hasTopics: false })
  uploads.start(chat.id)
  await finished()
  expect(uploads.state()).toMatchObject({ report: { sentFiles: 0, stoppedBy: 'topics-off' } })
  expect(telegram.calls).toEqual(['getChat'])
})

test('a wait is told to the window at once', async () => {
  const waiting = Promise.withResolvers<undefined>()
  const { uploads, telegram, chat, states, finished } = await setup({
    pause: () => waiting.promise,
  })
  telegram.failNext('send', new FloodWaitError(30))
  uploads.start(chat.id)
  await vi.waitFor(() =>
    expect(states.at(-1)).toMatchObject({ progress: { wait: { reason: 'flood' } } }),
  )
  waiting.resolve(undefined)
  await finished()
})

test('a stop ends the upload and leaves nothing behind', async () => {
  const { uploads, telegram, chat, dir } = await setup({
    pause: (_ms, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')))
      }),
  })
  telegram.failNext('send', new FloodWaitError(3600))
  uploads.start(chat.id)
  await vi.waitFor(() =>
    expect(uploads.state()).toMatchObject({ progress: { wait: { reason: 'flood' } } }),
  )
  await uploads.stop()
  expect(uploads.isRunning()).toBe(false)
  expect(uploads.state()).toEqual({ step: 'idle' })
  expect(telegram.messagesIn(chat.id, 'Архів')).toEqual([])
  await expect(readdir(join(dir, 'temp'))).resolves.toEqual([])
})

test('the account learns that its session has ended', async () => {
  const { uploads, telegram, chat, errors, finished } = await setup()
  telegram.failNext('send', new SignedOutError())
  uploads.start(chat.id)
  await finished()
  expect(errors).toEqual([expect.any(SignedOutError)])
  expect(uploads.state()).toMatchObject({ report: { stoppedBy: 'signed-out' } })
})

test('an unforeseen error is shown as such, and a new upload can start', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const { uploads, telegram, chat, finished } = await setup()
  telegram.failNext('send', new Error('boom'))
  uploads.start(chat.id)
  await finished()
  expect(uploads.state()).toMatchObject({ report: null })
  expect(log).toHaveBeenCalledOnce()
  uploads.start(chat.id)
  await vi.waitFor(() =>
    expect(uploads.state()).toMatchObject({ step: 'finished', report: { sentFiles: 3 } }),
  )
  log.mockRestore()
})
