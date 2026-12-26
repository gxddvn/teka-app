import { chmod, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { checkRootFolder } from '../core/root-folder'
import { FloodWaitError, SignedOutError, TelegramRefusal } from '../core/telegram'
import type { WorkState } from '../core/types'
import { uploadRules } from '../core/upload-rules'
import { FakeTelegram } from '../testing/fake-telegram'
import { memoryRecord } from '../testing/memory-record'
import { memoryJournal } from '../testing/state'
import { listTree, makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { WorkService, type WorkServiceDeps } from './work-service'

const ZIP = buildZip(
  ['Море/2.txt', '1.txt'].map((name) => ({ name, data: name, flags: UTF8_FLAG })),
)

async function setup(deps: Partial<WorkServiceDeps> = {}) {
  const root = await makeTempDir()
  await writeTree(root, { 'Фото.zip': ZIP, 'Дача/3.txt': '3', '4.txt': '4' })
  const telegram = new FakeTelegram()
  const chat = telegram.addChat()
  const states: WorkState[] = []
  const errors: unknown[] = []
  const record = memoryRecord()
  const journal = memoryJournal()
  const work = new WorkService({
    account: {
      use: async (use) => {
        try {
          return await use(telegram)
        } catch (error) {
          errors.push(error)
          throw error
        }
      },
    },
    currentFolder: () => checkRootFolder(root),
    rules: () => uploadRules(),
    freeSpace: () => Promise.resolve(1e12),
    record,
    journal: () => journal,
    makePreview: () => Promise.resolve(new Uint8Array([1])),
    makeThumbnail: () => Promise.resolve(null),
    pause: () => Promise.resolve(),
    onChange: (state) => states.push(state),
    log: () => undefined,
    ...deps,
  })
  const reaches = (step: WorkState['step']) =>
    vi.waitFor(() => expect(work.state().step).toBe(step))
  const prepare = async () => {
    work.prepare()
    await reaches('plan')
  }
  const inTemp = () => listTree(join(root, '_temp'))
  return { root, telegram, chat, states, errors, record, work, reaches, prepare, inTemp }
}

/** Waits for the end of time or for a stop. */
const forever: WorkServiceDeps['pause'] = (_ms, signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')))
  })

test('the whole way from a folder to Telegram and back to the start', async () => {
  const { root, work, telegram, chat, states, prepare, reaches, inTemp } = await setup()
  await prepare()
  expect(states[0]).toMatchObject({ step: 'preparing' })
  expect(work.state()).toMatchObject({
    plan: {
      fileCount: 4,
      sources: [{ name: 'Фото.zip' }, { name: 'Дача' }, { kind: 'loose' }],
    },
  })
  await expect(inTemp()).resolves.toHaveLength(2)
  // Nothing has been sent or asked so far.
  expect(telegram.calls).toEqual([])

  work.begin(chat.id)
  expect(work.isMoving()).toBe(true)
  await reaches('finished')
  expect(work.state()).toMatchObject({
    progress: {
      done: { files: 4 },
      sources: [{ moved: true }, { moved: true }, { moved: true }],
      current: null,
    },
    report: { sentFiles: 4, failed: [], stoppedBy: null },
  })
  expect(states.at(-1)).toEqual(work.state())
  expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(1)
  expect(telegram.messagesIn(chat.id, 'Море')).toHaveLength(1)
  await expect(listTree(root)).resolves.toEqual([
    '_done/4.txt',
    '_done/Дача/3.txt',
    '_done/Фото.zip',
  ])
  await expect(readdir(join(root, '_temp'))).resolves.toEqual([])

  await work.cancel()
  expect(work.state()).toEqual({ step: 'idle', problem: null })
  expect(work.isIdle()).toBe(true)
})

describe('preparation', () => {
  test('without free space says how much is needed and can be repeated', async () => {
    const freeSpace = vi.fn(() => Promise.resolve(1000))
    const { work, reaches, inTemp } = await setup({ freeSpace })
    work.prepare()
    await reaches('no-space')
    expect(work.state()).toEqual({ step: 'no-space', need: 500_008_192, free: 1000 })
    await expect(inTemp()).resolves.toEqual([])
    freeSpace.mockResolvedValue(1e12)
    work.prepare()
    await reaches('plan')
  })

  test('leaving the plan removes what was unpacked', async () => {
    const { work, prepare, root, record } = await setup()
    await prepare()
    await work.cancel()
    expect(work.state()).toEqual({ step: 'idle', problem: null })
    await expect(listTree(root)).resolves.toEqual(['4.txt', 'Дача/3.txt', 'Фото.zip'])
    expect(record.folders).toEqual([])
  })

  test('can be stopped in the middle', async () => {
    const waiting = Promise.withResolvers<number>()
    const freeSpace = vi.fn(() => waiting.promise)
    const { work, inTemp, telegram } = await setup({ freeSpace })
    work.prepare()
    await vi.waitFor(() => expect(freeSpace).toHaveBeenCalled())
    const cancelling = work.cancel()
    waiting.resolve(1e12)
    await cancelling
    expect(work.state()).toEqual({ step: 'idle', problem: null })
    await expect(inTemp()).resolves.toEqual([])
    expect(telegram.calls).toEqual([])
  })

  test('a new launch removes what the last one has left', async () => {
    const first = await setup()
    await first.prepare()
    const next = await setup({ record: first.record })
    next.work.start()
    await vi.waitFor(() => expect(first.record.folders).toEqual([]))
    await expect(first.inTemp()).resolves.toEqual([])
  })

  test('says what is wrong with the folder', async () => {
    const { work, root } = await setup()
    await chmod(root, 0o500)
    work.prepare()
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'read-only' }))
    await chmod(root, 0o700)
    await rm(root, { recursive: true })
    work.prepare()
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'missing' }))
  })

  test('without the journal nothing starts: files could go twice', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const journal = () => {
      throw new Error('file is not a database')
    }
    const { work, inTemp } = await setup({ journal })
    work.prepare()
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'no-journal' }))
    await expect(inTemp()).rejects.toThrow('ENOENT')
    log.mockRestore()
  })

  test('an unforeseen error is not silent', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { work } = await setup({ freeSpace: () => Promise.reject(new Error('boom')) })
    work.prepare()
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'failed' }))
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })
})

test('a look inside a topic', async () => {
  const { work, prepare } = await setup()
  expect(work.topicFiles(0)).toBeNull()
  await prepare()
  expect(work.topicFiles(1)).toEqual({
    files: [{ folder: [], name: '2.txt', size: 14 }],
    total: 1,
  })
  expect(work.topicFiles(99)).toBeNull()
  expect(work.topicFiles(-1)).toBeNull()
})

describe('sending', () => {
  test('starts only from the plan and only once', async () => {
    const { work, prepare, telegram, chat, reaches } = await setup()
    work.begin(chat.id)
    expect(work.state().step).toBe('idle')
    await prepare()
    work.begin(chat.id)
    work.begin(chat.id)
    work.prepare()
    await reaches('finished')
    expect(telegram.messagesIn(chat.id, 'Море')).toHaveLength(1)
  })

  test('every message gets its own random number', async () => {
    const { work, prepare, telegram, chat, reaches } = await setup()
    await prepare()
    work.begin(chat.id)
    await reaches('finished')
    const numbers = telegram
      .topicsOf(chat.id)
      .flatMap(({ title }) => telegram.messagesIn(chat.id, title).map(({ randomId }) => randomId))
    expect(new Set(numbers).size).toBe(4)
  })

  test('a pause holds it and tells the window at once', async () => {
    const { work, prepare, telegram, chat, states, reaches } = await setup()
    await prepare()
    work.begin(chat.id)
    work.pause()
    expect(states.at(-1)).toMatchObject({ step: 'moving', isPaused: true })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(telegram.calls).not.toContain('send')
    work.resume()
    expect(states.at(-1)).toMatchObject({ step: 'moving', isPaused: false })
    await reaches('finished')
  })

  test('a group that does not fit any more stops the start and says why', async () => {
    const { work, prepare, telegram, chat, reaches } = await setup()
    await prepare()
    telegram.updateChat(chat.id, { hasTopics: false })
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 0, stoppedBy: 'topics-off' } })
    expect(telegram.calls).toEqual(['getChat'])
  })

  test('a wait is told to the window at once', async () => {
    const waiting = Promise.withResolvers<undefined>()
    const { work, prepare, telegram, chat, states, reaches } = await setup({
      pause: () => waiting.promise,
    })
    await prepare()
    telegram.failNext('send', new FloodWaitError(30))
    work.begin(chat.id)
    await vi.waitFor(() =>
      expect(states.at(-1)).toMatchObject({ progress: { wait: { reason: 'flood' } } }),
    )
    waiting.resolve(undefined)
    await reaches('finished')
  })

  test.each([false, true])('closing the app ends it and clears up, paused: %s', async (paused) => {
    const { work, prepare, root, telegram, chat } = await setup({ pause: forever })
    await prepare()
    telegram.failNext('send', new FloodWaitError(3600))
    work.begin(chat.id)
    if (paused) work.pause()
    else {
      await vi.waitFor(() =>
        expect(work.state()).toMatchObject({ progress: { wait: { reason: 'flood' } } }),
      )
    }
    // The button «Back» never stops the sending.
    await work.cancel()
    expect(work.isMoving()).toBe(true)
    await work.stop()
    expect(work.isIdle()).toBe(true)
    await expect(listTree(root)).resolves.toEqual(['4.txt', 'Дача/3.txt', 'Фото.zip'])
  })
})

describe('another attempt', () => {
  test('sends the rest, and the archive leaves too', async () => {
    const { work, prepare, root, telegram, chat, reaches, inTemp } = await setup()
    await prepare()
    let count = 0
    const send = telegram.send.bind(telegram)
    telegram.send = (...args) => {
      count += 1
      if (count === 3) telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
      return send(...args)
    }
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({
      progress: {
        sources: [{ moved: false, reason: 'not-all-sent' }, { moved: true }, { moved: true }],
      },
      report: { sentFiles: 3, failed: [{ path: ['Море', '2.txt'], reason: 'refused' }] },
    })
    // The unpacked files are still needed.
    await expect(inTemp()).resolves.toHaveLength(2)

    work.retry()
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4, failed: [] } })
    expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(1)
    await expect(inTemp()).resolves.toEqual([])
    await expect(readdir(root)).resolves.toEqual(['_done', '_temp'])
  })

  test('is possible after the account was signed out', async () => {
    const { work, prepare, telegram, chat, errors, reaches } = await setup()
    await prepare()
    telegram.failNext('send', new SignedOutError())
    work.begin(chat.id)
    await reaches('finished')
    // The account has learned about it too.
    expect(errors).toEqual([expect.any(SignedOutError)])
    expect(work.state()).toMatchObject({ report: { stoppedBy: 'signed-out' } })
    work.retry()
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4, stoppedBy: null } })
  })

  test('without an account says that at once', async () => {
    const { work, prepare, chat, reaches } = await setup({
      account: { use: () => Promise.reject(new SignedOutError()) },
    })
    await prepare()
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 0, stoppedBy: 'signed-out' } })
  })

  test('is possible after an unforeseen error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { work, prepare, telegram, chat, reaches } = await setup()
    await prepare()
    telegram.failNext('send', new Error('boom'))
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: null })
    expect(log).toHaveBeenCalledOnce()
    work.retry()
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4 } })
    log.mockRestore()
  })
})
