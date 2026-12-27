import { readdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { checkRootFolder } from '../core/root-folder'
import { prepareFolder } from '../core/prepare'
import { TempFolder } from '../core/temp-folder'
import {
  ConnectionLostError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
} from '../core/telegram'
import type { WorkState } from '../core/types'
import { uploadRules } from '../core/upload-rules'
import { FakeTelegram, type FakeMessage } from '../testing/fake-telegram'
import { memoryLog } from '../testing/memory-log'
import { memoryRecord } from '../testing/memory-record'
import { memoryJournal } from '../testing/state'
import { forbid, openElsewhere } from '../testing/access'
import { listTree, makeTempDir, writeTree } from '../testing/temp-dir'
import { isWindows } from '../testing/windows'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { WorkService, type WorkServiceDeps } from './work-service'

const utf8 = (entry: { name: string; data: string }) => ({ ...entry, flags: UTF8_FLAG })
const ZIP = buildZip(['Море/2.txt', '1.txt'].map((name) => utf8({ name, data: name })))

type World = Awaited<ReturnType<typeof makeWorld>>

/** Everything that outlives the app. */
async function makeWorld() {
  const root = await makeTempDir()
  await writeTree(root, { 'Фото.zip': ZIP, 'Дача/3.txt': '3', '4.txt': '4' })
  const telegram = new FakeTelegram()
  return {
    root,
    telegram,
    chat: telegram.addChat(),
    record: memoryRecord(),
    journal: memoryJournal(),
  }
}

async function setup(deps: Partial<WorkServiceDeps> = {}, world?: World) {
  const { root, telegram, chat, record, journal } = (world ??= await makeWorld())
  const states: WorkState[] = []
  const errors: unknown[] = []
  const log = memoryLog()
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
    describeParts: ({ name, parts }) => ({ text: `${name}: ${parts}`, variants: [] }),
    pause: () => Promise.resolve(),
    onChange: (state) => states.push(state),
    log,
    ...deps,
  })
  const reaches = (step: WorkState['step']) =>
    // A held file on Windows is tried again for a second and a half.
    vi.waitFor(() => expect(work.state().step).toBe(step), { interval: 5, timeout: 10_000 })
  const prepare = async () => {
    work.prepare(chat.id)
    await reaches('plan')
  }
  const inTemp = () => listTree(join(root, '_temp'))
  return { ...world, world, states, errors, log, work, reaches, prepare, inTemp }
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
    const { work, chat, reaches, inTemp } = await setup({ freeSpace })
    work.prepare(chat.id)
    await reaches('no-space')
    expect(work.state()).toEqual({ step: 'no-space', need: 500_008_192, free: 1000, cloudSize: 0 })
    await expect(inTemp()).resolves.toEqual([])
    freeSpace.mockResolvedValue(1e12)
    work.prepareAgain()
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
    const { work, chat, inTemp, telegram } = await setup({ freeSpace })
    work.prepare(chat.id)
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
    const { work, chat, root } = await setup()
    const allow = await forbid('changing', root)
    work.prepare(chat.id)
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'read-only' }))
    await allow()
    await rm(root, { recursive: true })
    work.prepare(chat.id)
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'missing' }))
  })

  test('without the journal nothing starts: files could go twice', async () => {
    const journal = () => {
      throw new Error('file is not a database')
    }
    const { work, chat, inTemp } = await setup({ journal })
    work.prepare(chat.id)
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'no-journal' }))
    await expect(inTemp()).rejects.toThrow('ENOENT')
  })

  test('an unforeseen error is not silent', async () => {
    const freeSpace = () => Promise.reject(new Error('boom'))
    const { work, chat, log } = await setup({ freeSpace })
    work.prepare(chat.id)
    await vi.waitFor(() => expect(work.state()).toEqual({ step: 'idle', problem: 'failed' }))
    expect(log.problems).toHaveLength(1)
  })
})

test('a look inside a topic', async () => {
  const { work, prepare } = await setup()
  expect(work.topicFiles(0)).toBeNull()
  await prepare()
  expect(work.topicFiles(1)).toEqual({
    files: [{ folder: [], name: '2.txt', size: 14, isSent: false }],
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
    work.prepare(chat.id)
    await reaches('finished')
    expect(telegram.messagesIn(chat.id, 'Море')).toHaveLength(1)
  })

  test('names that the disk cannot take reach Telegram as they are, and only once', async () => {
    const names = [
      'Гра: літо/10:30?.txt',
      'Гра: літо/10_30_.txt',
      'Гра: літо/nul.txt',
      'Дім./*.txt',
    ]
    const makeRoot = async () => {
      const root = await makeTempDir()
      const zip = buildZip(names.map((name) => utf8({ name, data: `це ${name}` })))
      await writeTree(root, { 'Архів.zip': zip })
      return root
    }
    const world = { ...(await makeWorld()), root: await makeRoot() }
    const { work, prepare, telegram, chat, reaches } = await setup({}, world)
    await prepare()
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4, failed: [] } })
    const inTelegram = () =>
      telegram.topicsOf(chat.id).flatMap(({ title }) =>
        telegram
          .messagesIn(chat.id, title)
          .map(({ name = '' }) => `${title}/${name}`)
          .sort(),
      )
    expect(inTelegram().sort()).toEqual([...names].sort())
    await expect(listTree(world.root)).resolves.toEqual(['_done/Архів.zip'])

    const copy = await setup({}, { ...world, root: await makeRoot() })
    await copy.prepare()
    expect(copy.work.state()).toMatchObject({ plan: { fileCount: 4, sentFiles: 4 } })
  })

  test.runIf(isWindows)(
    'a folder with an open file is moved later and never sent again',
    async () => {
      const world = await makeWorld()
      const first = await setup({}, world)
      await first.prepare()
      const close = await openElsewhere(join(world.root, 'Дача/3.txt'))
      first.work.begin(world.chat.id)
      await first.reaches('finished')
      expect(first.work.state()).toMatchObject({
        progress: {
          sources: [{ moved: true }, { moved: false, reason: 'in-use' }, { moved: true }],
        },
        report: { sentFiles: 4, failed: [] },
      })
      await first.work.stop()
      await close()
      const next = await setup({}, world)
      await next.prepare()
      next.work.begin(world.chat.id)
      await next.reaches('finished')
      await expect(listTree(world.root)).resolves.toContain('_done/Дача/3.txt')
      expect(world.telegram.messagesIn(world.chat.id, 'Дача')).toHaveLength(1)
    },
  )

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

describe('a cancelled sending', () => {
  const yes = () => Promise.resolve(true)

  test('goes on when the owner is not sure', async () => {
    const { work, prepare, chat, reaches } = await setup()
    await prepare()
    work.begin(chat.id)
    work.pause()
    await work.abandon(() => Promise.resolve(false))
    expect(work.isMoving()).toBe(true)
    work.resume()
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4 } })
  })

  test('leaves everything in its place and tells what is left', async () => {
    const { work, prepare, root, telegram, chat, record } = await setup({ pause: forever })
    await prepare()
    let count = 0
    const send = telegram.send.bind(telegram)
    telegram.send = (...args) => {
      count += 1
      if (count === 2) telegram.failNext('send', new FloodWaitError(3600))
      return send(...args)
    }
    work.begin(chat.id)
    await vi.waitFor(() =>
      expect(work.state()).toMatchObject({ progress: { wait: { reason: 'flood' } } }),
    )
    await work.abandon(yes)
    expect(work.state()).toEqual({ step: 'idle', problem: null })
    // «4.txt» was the only one that got through.
    await expect(listTree(root)).resolves.toEqual(['_done/4.txt', 'Дача/3.txt', 'Фото.zip'])
    expect(record.folders).toEqual([])
    await expect(work.unfinished()).resolves.toMatchObject({ fileCount: 3, sentFiles: 0 })
  })

  test('does not take away a report that came while the owner was thinking', async () => {
    const { work, prepare, chat, reaches } = await setup()
    await prepare()
    work.begin(chat.id)
    const answer = Promise.withResolvers<boolean>()
    const isSure = vi.fn(() => answer.promise)
    const asked = work.abandon(isSure)
    // The button may be pressed twice before the question comes up.
    await work.abandon(isSure)
    expect(isSure).toHaveBeenCalledOnce()
    await reaches('finished')
    answer.resolve(true)
    await asked
    expect(work.state()).toMatchObject({ step: 'finished', report: { sentFiles: 4 } })
    await work.abandon(isSure)
    expect(isSure).toHaveBeenCalledOnce()
  })
})

// Dozens of whole transfers, one after another: a busy server needs more than the usual 5 seconds.
describe('at any request to Telegram', { timeout: 60_000 }, () => {
  const REQUESTS = ['getChat', 'listTopics', 'createTopic', 'upload', 'send'] as const
  /** Long enough for everything that does not wait for anything. */
  const moment = () => new Promise((resolve) => setTimeout(resolve, 2))

  /** Calls `act` before the request with this number, or right after the server has done it. */
  async function run(number: number, isDone: boolean, act: (work: WorkService) => Promise<void>) {
    const world = await setup()
    const { work, telegram, chat, prepare, reaches, root } = world
    await prepare()
    let count = 0
    const watched = telegram as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    for (const method of REQUESTS) {
      const request = watched[method]?.bind(telegram)
      watched[method] = async (...args) => {
        count += 1
        const isNow = count === number
        if (isNow && !isDone) await act(work)
        const answer = await request?.(...args)
        if (isNow && isDone) {
          await act(work)
          // The answer never arrives when the request is cancelled.
          const { signal } = args.at(-1) as { signal?: AbortSignal }
          signal?.throwIfAborted()
        }
        return answer
      }
    }
    work.begin(chat.id)
    await vi.waitFor(() => expect(work.isMoving()).toBe(false), { interval: 5 })
    if (work.state().step === 'idle') {
      await vi.waitFor(() => expect(work.isIdle()).toBe(true))
      if (await work.unfinished()) work.goOn()
      else work.prepare(chat.id)
      await reaches('finished')
    }
    const topics = telegram.topicsOf(chat.id).map(({ title }) => ({
      // Loose files go to a topic that is called like the folder, and that is new every time.
      title: title === basename(root) ? 'корінь' : title,
      files: telegram.messagesIn(chat.id, title).map(({ name, text }) => name ?? text),
    }))
    return { count, topics, state: work.state(), tree: await listTree(root) }
  }

  test.each([
    [
      'a pause',
      async (work: WorkService) => {
        work.pause()
        await moment()
        work.resume()
      },
    ],
    [
      'a cancelled sending that goes on later',
      async (work: WorkService) => {
        void work.abandon(() => Promise.resolve(true))
        await moment()
      },
    ],
  ])('%s loses nothing and sends nothing twice', async (_name, act) => {
    const calm = await run(0, false, act)
    expect(calm.count).toBeGreaterThan(10)
    for (let number = 1; number <= calm.count; number += 1) {
      for (const isDone of [false, true]) {
        const { topics, tree, state } = await run(number, isDone, act)
        const which = `request ${number}, done: ${isDone}`
        expect(topics, which).toEqual(calm.topics)
        expect(tree, which).toEqual(calm.tree)
        expect(state, which).toMatchObject({ report: { failed: [], stoppedBy: null } })
      }
    }
  })
})

describe('the report', () => {
  /** A folder with everything that can go wrong. */
  async function trouble() {
    const rules = { ...uploadRules(), maxFileSize: 60, partSize: 60 }
    const world = await setup({ rules: () => rules })
    const { root, work, telegram, chat, reaches } = world
    await writeTree(root, {
      'Дача/велике.txt': 'х'.repeat(61),
      'Дача/порожнє.txt': '',
      'Дача/Сад/5.txt': '5',
      'Дача/змінене.txt': 'було',
      'Закрита/6.txt': '6',
      'Закрита/7.txt': '7',
      'зламаний.zip': 'не архів',
    })
    const { id } = telegram.addTopic(chat.id, { title: 'Закрита' })
    telegram.closeTopic(chat.id, id)
    await world.prepare()
    // The owner goes on with the folder while the plan is on the screen, and during the sending.
    await writeTree(root, { 'Дача/Сад/нове.txt': 'н' })
    const send = telegram.send.bind(telegram)
    telegram.send = async (message, options) => {
      const answer = await send(message, options)
      const { content } = message
      if (content.kind === 'document' && content.file.name === 'змінене.txt')
        await writeTree(root, { 'Дача/змінене.txt': 'стало інакше' })
      return answer
    }
    return {
      ...world,
      /** Every file that is not in `_done` and not named in the report. */
      forgotten: async () => {
        work.begin(chat.id)
        await reaches('finished')
        const state = work.state()
        if (state.step !== 'finished') throw new Error('Not finished')
        const { plan, report } = state
        const named = [
          ...report.failed.map(({ path }) => path),
          ...report.waiting,
          ...report.changed,
          ...plan.skipped.map(({ path }) => path),
          ...plan.warnings.map(({ path }) => path),
        ].map((path) => path.join('/'))
        expect(new Set(named).size, named.join(', ')).toBe(named.length)
        const left = (await listTree(root)).filter((path) => !/^_(done|temp)\//.test(path))
        // Topics of an archive have names of their own, loose files stand under the root.
        const places = named.map((path) => path.replace(`${basename(root)}/`, ''))
        return { report, left: left.filter((path) => !places.includes(path)) }
      },
    }
  }

  test('names every file that is not in Telegram, with the reason', async () => {
    const { forgotten } = await trouble()
    const { report, left } = await forgotten()
    expect(report).toMatchObject({
      failed: [
        { path: ['Закрита', '6.txt'], reason: 'topic-closed' },
        { path: ['Закрита', '7.txt'], reason: 'topic-closed' },
      ],
      waiting: [],
      changed: [
        ['Дача', 'змінене.txt'],
        ['Дача', 'Сад', 'нове.txt'],
      ],
    })
    // It has arrived, and its folder stays only because of the others.
    expect(left).toEqual(['Дача/3.txt', 'Дача/Сад/5.txt', 'Дача/велике.txt'])
    // A file in pieces is one file: 1, 2, 3, 4, 5, the changed one and the big one.
    expect(report.sentFiles).toBe(7)
  })

  test.each([new SignedOutError(), new Error('boom')])(
    'names what is still waiting after a stop: %s',
    async (error) => {
      const { forgotten, telegram } = await trouble()
      // The closed topic is passed by, «4.txt» and one more file get through.
      const send = telegram.send.bind(telegram)
      let count = 0
      telegram.send = (...args) => {
        count += 1
        if (count === 3) telegram.failNext('send', error)
        return send(...args)
      }
      const { report, left } = await forgotten()
      expect(report.failed).toHaveLength(2)
      expect(report.sentFiles + report.failed.length + report.waiting.length).toBe(9)
      expect(report.waiting).toContainEqual(['Фото', '1.txt'])
      expect(report.waiting).toContainEqual(['Море', '2.txt'])
      // The archive is named by its files. The folder was not looked at again, so nobody has seen
      // the new file yet; the source itself is shown as one that is still waiting.
      expect(left).toEqual(['Дача/3.txt', 'Дача/Сад/нове.txt', 'Фото.zip'])
    },
  )
})

describe('something new in the folder during the sending', () => {
  test('is named in the report, or it would say that everything is in Telegram', async () => {
    const { root, work, chat, prepare, reaches } = await setup()
    await prepare()
    await writeTree(root, {
      'Нова/1.txt': '1',
      'нове.pdf': 'н',
      '.DS_Store': 'x',
      '_temp/чуже.txt': 'x',
    })
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4, stoppedBy: null } })
    const { report } = work.state() as Extract<WorkState, { step: 'finished' }>
    expect(report.changed.toSorted()).toEqual([['Нова'], ['нове.pdf']])
  })

  test('is noticed even in the place of what has left', async () => {
    const { root, work, chat, telegram, prepare, reaches } = await setup()
    await prepare()
    const send = telegram.send.bind(telegram)
    telegram.send = async (message, options) => {
      // Topics go from the last one: «4.txt» and «Дача» have left before the archive.
      if (message.content.kind === 'document' && message.content.file.name === '1.txt')
        await writeTree(root, { 'Дача/ще.txt': 'щ', '4.txt': 'інше' })
      return send(message, options)
    }
    work.begin(chat.id)
    await reaches('finished')
    const { report } = work.state() as Extract<WorkState, { step: 'finished' }>
    expect(report.changed.toSorted()).toEqual([['4.txt'], ['Дача']])
    await expect(listTree(root)).resolves.toEqual([
      '4.txt',
      '_done/4.txt',
      '_done/Дача/3.txt',
      '_done/Фото.zip',
      'Дача/ще.txt',
    ])
  })
})

describe('another attempt', () => {
  test('still says that a file is gone after its folder has left', async () => {
    const { root, work, chat, telegram, prepare, reaches } = await setup()
    await writeTree(root, { 'Дача/зникне.txt': 'з' })
    await prepare()
    await rm(join(root, 'Дача/зникне.txt'))
    telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
    work.begin(chat.id)
    await reaches('finished')
    const gone = { path: ['Дача', 'зникне.txt'], reason: 'missing' }
    const loose = { path: [basename(root), '4.txt'], reason: 'refused' }
    expect(work.state()).toMatchObject({
      progress: { sources: [{ moved: true }, { moved: true }, { moved: false }] },
      report: { failed: [loose, gone], waiting: [] },
    })
    // A new folder with the old name must not bring the file back either.
    await writeTree(root, { 'Дача/зникне.txt': 'зовсім інше' })
    work.retry()
    await reaches('finished')
    expect(work.state()).toMatchObject({
      progress: { sources: [{ moved: true }, { moved: true }, { moved: true }] },
      report: { sentFiles: 4, failed: [gone], waiting: [], changed: [['Дача']] },
    })
    expect(telegram.messagesIn(chat.id, 'Дача')).toHaveLength(1)
  })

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
    const { work, prepare, telegram, chat, reaches, log } = await setup()
    await prepare()
    telegram.failNext('send', new Error('boom'))
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({
      report: {
        sentFiles: 0,
        failed: [],
        waiting: expect.objectContaining({ length: 4 }) as unknown,
        stoppedBy: 'crashed',
      },
    })
    expect(log.problems).toHaveLength(1)
    work.retry()
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 4 } })
  })
})

describe('a folder that is in Telegram already', () => {
  const TREE = { 'Фото.zip': ZIP, 'Дача/3.txt': '3', 'Дача/Сад/5.jpg': '5', '4.txt': '4' }
  const ORIGINALS = ['1.txt', '2.txt', '3.txt', '4.txt', '5.jpg']

  /** A folder with the same name on another disk. */
  async function makeCopy(world: World, tree: Parameters<typeof writeTree>[1] = TREE) {
    const root = join(await makeTempDir(), 'Архів')
    await writeTree(root, tree)
    return { ...world, root, record: memoryRecord() }
  }
  async function sent(deps: Partial<WorkServiceDeps> = {}, tree = TREE) {
    const world = await makeCopy(await makeWorld(), tree)
    const { prepare, work, reaches } = await setup(deps, world)
    await prepare()
    work.begin(world.chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { failed: [], stoppedBy: null } })
    await work.stop()
    world.telegram.calls.length = 0
    return world
  }
  /** Files in the group, without previews. */
  const originals = ({ telegram, chat }: World) =>
    telegram
      .topicsOf(chat.id)
      .flatMap(({ title }) => telegram.messagesIn(chat.id, title))
      .flatMap(({ kind, name }) => (kind === 'document' ? [name] : []))
      .sort()
  const idOf = ({ telegram, chat }: World, title: string, file: string) => {
    const messages = telegram.messagesIn(chat.id, title)
    return messages.find(({ kind, name }) => kind === 'document' && name === file)?.id ?? 0
  }

  test('a copy of it has nothing new and only moves to _done', async () => {
    const world = await sent()
    const copy = await makeCopy(world)
    const { prepare, work, reaches } = await setup({}, copy)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 5, sentFiles: 5, sentSize: 22 } })
    expect(work.topicFiles(2)).toMatchObject({ files: [{ isSent: true }, { isSent: true }] })
    work.begin(world.chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({
      progress: { done: { files: 5, bytes: 22 } },
      report: { sentFiles: 5, recalledFiles: 5, failed: [], stoppedBy: null },
    })
    expect(world.telegram.calls).not.toContain('send')
    expect(world.telegram.calls).not.toContain('upload')
    expect(world.telegram.calls).not.toContain('createTopic')
    await expect(listTree(copy.root)).resolves.toEqual([
      '_done/4.txt',
      '_done/Дача/3.txt',
      '_done/Дача/Сад/5.jpg',
      '_done/Фото.zip',
    ])
    await expect(work.unfinished()).resolves.toBeNull()
  })

  test('so does the same folder that was put back', async () => {
    const world = await sent()
    await writeTree(world.root, TREE)
    const { prepare, work, reaches } = await setup({}, world)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { sentFiles: 5 } })
    work.begin(world.chat.id)
    await reaches('finished')
    expect(originals(world)).toEqual(ORIGINALS)
  })

  test('only what is new in a copy goes, whatever its name and size are', async () => {
    const world = await sent()
    const changed = { ...TREE, 'Дача/3.txt': 'z', 'Дача/нове.txt': 'н', 'Сад/3.txt': '3' }
    const copy = await makeCopy(world, changed)
    const { prepare, work, reaches } = await setup({}, copy)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 7, sentFiles: 4 } })
    work.begin(world.chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 7, recalledFiles: 4, failed: [] } })
    expect(originals(world)).toEqual([...ORIGINALS, '3.txt', '3.txt', 'нове.txt'].sort())
    // Both versions are known from now on.
    const next = await setup({}, await makeCopy(world, changed))
    await next.prepare()
    expect(next.work.state()).toMatchObject({ plan: { fileCount: 7, sentFiles: 7 } })
  })

  test('a file whose message was deleted goes again, and so does a whole topic', async () => {
    const world = await sent()
    const { telegram, chat } = world
    telegram.deleteMessage(chat.id, idOf(world, 'Дача', '3.txt'))
    telegram.deleteTopic(
      chat.id,
      telegram.topicsOf(chat.id).find((t) => t.title === 'Море')?.id ?? 0,
    )
    const copy = await makeCopy(world)
    const { prepare, work, reaches } = await setup({}, copy)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 5, sentFiles: 3 } })
    work.begin(chat.id)
    await reaches('finished')
    expect(originals(world)).toEqual(ORIGINALS)
    expect(work.state()).toMatchObject({ report: { sentFiles: 5, recalledFiles: 3 } })
  })

  test('another group knows nothing about it', async () => {
    const world = await sent()
    const other = world.telegram.addChat({ title: 'Інша' })
    const copy = { ...(await makeCopy(world)), chat: other }
    const { prepare, work, reaches } = await setup({}, copy)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { sentFiles: 0 } })
    // Nothing to compare, so nobody was asked.
    expect(world.telegram.calls).toEqual([])
    work.begin(other.id)
    await reaches('finished')
    expect(originals(copy)).toEqual(ORIGINALS)
  })

  test('goes once more when the owner wants that, also after a sudden end', async () => {
    const world = await sent()
    const copy = await makeCopy(world)
    const { prepare, work, reaches } = await setup({}, copy)
    await prepare()
    world.telegram.failNext('send', new SignedOutError())
    work.begin(world.chat.id, true)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 0, recalledFiles: 0 } })
    await work.stop()

    const next = await setup({}, copy)
    next.work.goOn()
    await next.reaches('finished')
    expect(next.work.state()).toMatchObject({ report: { sentFiles: 5, recalledFiles: 0 } })
    expect(originals(world)).toEqual([...ORIGINALS, ...ORIGINALS].sort())
  })

  test('without a connection there is no plan that would send it twice', async () => {
    const world = await sent()
    const copy = await makeCopy(world)
    const { work, reaches, chat, telegram, inTemp } = await setup({}, copy)
    for (let count = 0; count < 3; count += 1)
      telegram.failNext('listTopics', new ConnectionLostError())
    work.prepare(chat.id)
    await reaches('idle')
    expect(work.state()).toEqual({ step: 'idle', problem: 'not-compared' })
    await vi.waitFor(async () => expect(await inTemp()).toEqual([]))
    // One failure is no reason to give up, and neither is a request to wait.
    telegram.failNext('listTopics', new ConnectionLostError())
    telegram.failNext('messagesById', new FloodWaitError(5))
    work.prepareAgain()
    await reaches('plan')
    expect(work.state()).toMatchObject({ plan: { sentFiles: 5 } })
  })

  test('goes again when Telegram does not show what is there', async () => {
    const world = await sent()
    const { prepare, work, telegram } = await setup({}, await makeCopy(world))
    telegram.failNext('messagesById', new TelegramRefusal('CHANNEL_PRIVATE'))
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 5, sentFiles: 0 } })
  })

  test('a topic that disappears after the plan takes its files with it', async () => {
    const world = await sent()
    const { prepare, work, reaches, telegram, chat } = await setup({}, await makeCopy(world))
    await prepare()
    telegram.failNext('getChat', new SignedOutError())
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 5, stoppedBy: 'signed-out' } })
    telegram.deleteTopic(
      chat.id,
      telegram.topicsOf(chat.id).find((t) => t.title === 'Дача')?.id ?? 0,
    )
    // The second attempt does not take the word of the plan once more.
    work.retry()
    await vi.waitFor(() =>
      expect(work.state()).toMatchObject({ step: 'finished', report: { stoppedBy: null } }),
    )
    expect(work.state()).toMatchObject({ report: { sentFiles: 5, recalledFiles: 3, failed: [] } })
    expect(originals(world)).toEqual(ORIGINALS)
  })

  test('a file in pieces is known by all of them', async () => {
    const rules = { ...uploadRules(), maxFileSize: 10, partSize: 4 }
    const tree = { 'Відео/а.bin': '0123456789ab' }
    const world = await sent({ rules: () => rules }, tree as unknown as typeof TREE)
    expect(originals(world)).toHaveLength(3)
    const look = async (content: string) => {
      const copy = await makeCopy(world, { 'Відео/а.bin': content })
      const next = await setup({ rules: () => rules }, copy)
      await next.prepare()
      return next.work.state()
    }
    // It is not among those that will go in pieces.
    await expect(look('0123456789ab')).resolves.toMatchObject({ plan: { sentFiles: 1, split: [] } })
    await expect(look('0123456789aX')).resolves.toMatchObject({ plan: { sentFiles: 0 } })
    world.telegram.deleteMessage(world.chat.id, idOf(world, 'Відео', 'а.bin.002'))
    await expect(look('0123456789ab')).resolves.toMatchObject({ plan: { sentFiles: 0 } })
  })
})

describe('after a sudden end', () => {
  /** Sends so many messages, and then nothing more happens in this launch. */
  async function interrupted(
    messages: number,
    chosen?: World,
    deps: Partial<WorkServiceDeps> = {},
  ) {
    const { world, work, prepare, telegram, chat } = await setup(deps, chosen)
    await prepare()
    const send = telegram.send.bind(telegram)
    let count = 0
    const stuck = Promise.withResolvers<undefined>()
    telegram.send = (...args) => {
      if (count === messages) {
        stuck.resolve(undefined)
        return new Promise(() => undefined)
      }
      count += 1
      return send(...args)
    }
    work.begin(chat.id)
    await stuck.promise
    telegram.send = send
    return world
  }
  async function planOf({ root, record }: World) {
    const temp = new TempFolder(root, record)
    const freeSpace = () => Promise.resolve(1e12)
    const folder = { path: root, name: 'Архів' }
    const result = await prepareFolder(folder, { rules: uploadRules(), temp, freeSpace })
    if (!result.ok) throw new Error('No space')
    return result
  }
  const everything = ({ telegram, chat }: World) =>
    telegram
      .topicsOf(chat.id)
      .flatMap(({ title }) => telegram.messagesIn(chat.id, title).map(({ name }) => name))
      .sort()

  test('the next launch tells what is left and goes on without a question', async () => {
    // Two sources have left the folder, and the archive stopped in the middle.
    const world = await interrupted(3)
    const { work, states, reaches } = await setup({}, world)
    await expect(work.unfinished()).resolves.toEqual({
      chatId: world.chat.id,
      chatTitle: 'Архів',
      fileCount: 2,
      sentFiles: 1,
    })
    work.goOn()
    await expect(work.unfinished()).resolves.toBeNull()
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 2, failed: [], stoppedBy: null } })
    expect(states.find(({ step }) => step === 'moving')).toMatchObject({
      progress: { fileCount: 2, done: { files: 1 } },
    })
    expect(everything(world)).toEqual(['1.txt', '2.txt', '3.txt', '4.txt'])
    await expect(readdir(world.root)).resolves.toEqual(['_done', '_temp'])
    await work.cancel()
    await expect(work.unfinished()).resolves.toBeNull()
  })

  test('a file that was deleted in Telegram meanwhile goes again, and the plan says so', async () => {
    const world = await interrupted(3)
    const { telegram, chat } = world
    const [lost] = telegram.messagesIn(chat.id, 'Море')
    telegram.deleteMessage(chat.id, lost?.id ?? 0)
    const { work, reaches } = await setup({}, world)
    work.goOn()
    await reaches('plan')
    expect(work.state()).toMatchObject({ plan: { fileCount: 2, sentFiles: 0 } })
    work.begin(chat.id)
    await reaches('finished')
    expect(everything(world)).toEqual(['1.txt', '2.txt', '3.txt', '4.txt'])
  })

  /** Stops after so many messages, deletes one of them and sends the folder in a new launch. */
  async function withoutOne(
    tree: Parameters<typeof writeTree>[1],
    messages: number,
    deleted: (message: FakeMessage) => boolean,
    { isAgain = false, ...deps }: Partial<WorkServiceDeps> & { isAgain?: boolean } = {},
  ) {
    const root = await makeTempDir()
    await writeTree(root, tree)
    const world = await interrupted(messages, { ...(await makeWorld()), root }, deps)
    const { telegram, chat } = world
    const inTopic = () => telegram.messagesIn(chat.id, 'Дача')
    expect(inTopic()).toHaveLength(messages)
    telegram.deleteMessage(chat.id, inTopic().find(deleted)?.id ?? 0)
    expect(inTopic()).toHaveLength(messages - 1)
    const { work, reaches, prepare } = await setup(deps, world)
    await prepare()
    work.begin(chat.id, isAgain)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { failed: [], stoppedBy: null } })
    await expect(listTree(root)).resolves.toEqual(Object.keys(tree).map((path) => `_done/${path}`))
    return inTopic().map(({ name, text }) => name ?? text)
  }
  const PIECES = { rules: () => ({ ...uploadRules(), maxFileSize: 10, partSize: 4 }) }

  test('«send again» also sends what was deleted in Telegram', async () => {
    const tree = { 'Дача/1.txt': '1', 'Дача/2.txt': '2', 'Дача/3.txt': '3' }
    const names = await withoutOne(tree, 2, ({ name }) => name === '2.txt', { isAgain: true })
    expect(names).toEqual(['1.txt', '1.txt', '2.txt', '3.txt'])
  })

  test('of a file in pieces only the deleted one goes again', async () => {
    const tree = { 'Дача/а.bin': '0123456789ab' }
    const isSecond = ({ name }: FakeMessage) => name === 'а.bin.002'
    const names = await withoutOne(tree, 3, isSecond, PIECES)
    expect(names).toEqual(['а.bin: 3', 'а.bin.001', 'а.bin.002', 'а.bin.003'])
    // And everything when the owner wants that: the first piece is there twice.
    const all = await withoutOne(tree, 3, isSecond, { ...PIECES, isAgain: true })
    expect(all.filter((name) => name === 'а.bin.002')).toHaveLength(1)
  })

  test('a photo without its original gets it back, but no second picture', async () => {
    const tree = { 'Дача/1.jpg': '1', 'Дача/2.txt': '2' }
    const names = await withoutOne(tree, 2, ({ name }) => name === '1.jpg')
    expect(names).toEqual(['preview.jpg', '1.jpg', '2.txt'])
  })

  test('a topic that is missing only from the list has not been deleted', async () => {
    const world = await interrupted(3)
    const { telegram, chat } = world
    const { work, prepare } = await setup({}, world)
    telegram.listTopics = () => Promise.resolve([])
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 2, sentFiles: 1 } })
    telegram.deleteTopic(
      chat.id,
      telegram.topicsOf(chat.id).find((t) => t.title === 'Море')?.id ?? 0,
    )
    await work.stop()
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 2, sentFiles: 0 } })
  })

  test('without a connection the journal is believed', async () => {
    const world = await interrupted(3)
    const { work, reaches, telegram } = await setup({}, world)
    for (let count = 0; count < 3; count += 1)
      telegram.failNext('listTopics', new ConnectionLostError())
    work.goOn()
    await reaches('finished')
    expect(everything(world)).toEqual(['1.txt', '2.txt', '3.txt', '4.txt'])
  })

  test('nothing unfinished means nothing to go on with', async () => {
    const { work, reaches, chat, prepare } = await setup()
    await expect(work.unfinished()).resolves.toBeNull()
    work.goOn()
    await vi.waitFor(() => expect(work.isIdle()).toBe(true))
    expect(work.state()).toEqual({ step: 'idle', problem: null })
    await prepare()
    work.begin(chat.id)
    await reaches('finished')
    await work.cancel()
    await expect(work.unfinished()).resolves.toBeNull()
  })

  test('new files are shown before anything is sent', async () => {
    const world = await interrupted(3)
    await writeTree(world.root, { 'Дача/нове.txt': 'нове' })
    const { work, reaches } = await setup({}, world)
    work.goOn()
    await reaches('plan')
    expect(work.state()).toMatchObject({ plan: { fileCount: 3, sentFiles: 1 } })
    expect(everything(world)).toHaveLength(3)
    work.begin(world.chat.id)
    await reaches('finished')
    expect(everything(world)).toHaveLength(5)
  })

  test('the usual way does not send anything twice either', async () => {
    const world = await interrupted(3)
    const { work, prepare, reaches } = await setup({}, world)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 2, sentFiles: 1 } })
    work.begin(world.chat.id)
    await reaches('finished')
    expect(everything(world)).toHaveLength(4)
  })

  test('another group gets everything', async () => {
    const world = await interrupted(3)
    const other = world.telegram.addChat({ title: 'Інша' })
    const { work, prepare, reaches } = await setup({}, world)
    await prepare()
    work.begin(other.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({ report: { sentFiles: 2 } })
    expect(everything({ ...world, chat: other })).toHaveLength(2)
  })

  test('a folder that was renamed meanwhile goes on too', async () => {
    const world = await interrupted(3)
    const root = `${world.root}-інша`
    await rename(world.root, root)
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const { work, reaches } = await setup({}, { ...world, root })
    await expect(work.unfinished()).resolves.toMatchObject({ fileCount: 2, sentFiles: 1 })
    work.goOn()
    await reaches('finished')
    expect(everything(world)).toEqual(['1.txt', '2.txt', '3.txt', '4.txt'])
    await expect(readdir(root)).resolves.toEqual(['_done', '_temp'])
  })

  test('a file is not taken for its twin that came from another folder', async () => {
    const world = await makeWorld()
    await writeTree(world.root, { 'Дача/3.txt': 'а' })
    for (const name of ['Фото.zip', '4.txt']) await rm(join(world.root, name))
    // The first folder stops before its only file gets to Telegram.
    await interrupted(0, world)
    const other = { ...world, root: await makeTempDir(), record: memoryRecord() }
    await writeTree(other.root, { 'Дача/3.txt': 'б' })
    const second = await setup({}, other)
    await second.prepare()
    second.work.begin(world.chat.id)
    await second.reaches('finished')
    expect(everything(world)).toEqual(['3.txt'])

    const { work, reaches, telegram, chat } = await setup({}, world)
    work.goOn()
    await reaches('finished')
    const messages = telegram.messagesIn(chat.id, 'Дача')
    expect(new Set(messages.map(({ sha256 }) => sha256)).size).toBe(2)
  })

  test('between the last message and the move only the move is left', async () => {
    const world = await makeWorld()
    const first = await setup({}, world)
    await first.prepare()
    // The folder cannot be changed, as if the app was gone before the first move.
    const allow = await forbid('changing', world.root)
    first.work.begin(world.chat.id)
    await first.reaches('finished')
    await allow()
    const { work, reaches, telegram } = await setup({}, world)
    await expect(work.unfinished()).resolves.toBeNull()
    const sent = telegram.calls.filter((method) => method === 'send').length
    await first.work.stop()
    work.prepare(world.chat.id)
    await reaches('plan')
    expect(work.state()).toMatchObject({ plan: { fileCount: 4, sentFiles: 4 } })
    work.begin(world.chat.id)
    await reaches('finished')
    expect(telegram.calls.filter((method) => method === 'send')).toHaveLength(sent)
    await expect(readdir(world.root)).resolves.toEqual(['_done', '_temp'])
  })

  test('a source that left the folder before that was written down is not unfinished', async () => {
    const world = await interrupted(3)
    // The last file of the archive has arrived, and the archive is in `_done` already.
    const { root, chat, journal } = world
    const { plan } = await planOf(world)
    const record = journal.begin(root, chat.id, plan.sources)
    for (const file of record.files.keys()) record.slotOf(file, 'main').confirm(null)
    const { work } = await setup({}, world)
    await expect(work.unfinished()).resolves.toMatchObject({ fileCount: 2, sentFiles: 2 })
    await rm(join(root, 'Фото.zip'))
    await expect(work.unfinished()).resolves.toBeNull()
  })

  test('files that the owner took away do not stay unfinished forever', async () => {
    const world = await interrupted(0)
    for (const name of ['Фото.zip', 'Дача', '4.txt'])
      await rm(join(world.root, name), { recursive: true })
    const { work, reaches } = await setup({}, world)
    await expect(work.unfinished()).resolves.toMatchObject({ fileCount: 4, sentFiles: 0 })
    work.goOn()
    await reaches('plan')
    expect(work.state()).toMatchObject({ plan: { fileCount: 0 } })
    await work.cancel()
    await expect(work.unfinished()).resolves.toBeNull()
  })

  test('a changed file goes again, a missing one is reported, a new one joins the plan', async () => {
    const world = await makeWorld()
    await rm(join(world.root, 'Фото.zip'))
    await writeTree(world.root, { 'Дача/а.txt': 'а', 'Дача/б.txt': 'б', '5.txt': '5' })
    // «3.txt», «а.txt» and «б.txt» stand in this order; the root files go first.
    await interrupted(4, world)
    await writeTree(world.root, { 'Дача/3.txt': 'інше', 'Дача/нове.txt': 'н' })
    await rm(join(world.root, 'Дача/б.txt'))

    const { work, reaches, telegram, chat } = await setup({}, world)
    work.goOn()
    await reaches('plan')
    const expected = {
      fileCount: 3,
      sentFiles: 1,
      changed: [['Дача', '3.txt']],
      missing: [['Дача', 'б.txt']],
    }
    expect(work.state()).toMatchObject({ plan: expected })
    work.begin(chat.id)
    await reaches('finished')
    expect(work.state()).toMatchObject({
      plan: { ...expected, sentFiles: 3 },
      report: { sentFiles: 3, failed: [] },
      progress: { sources: [{ moved: true }] },
    })
    expect(telegram.messagesIn(chat.id, 'Дача').map(({ name }) => name)).toEqual([
      '3.txt',
      'а.txt',
      '3.txt',
      'нове.txt',
    ])
    await expect(readdir(world.root)).resolves.toEqual(['_done', '_temp'])
  })

  test('an archive that has vanished is named once, not file by file', async () => {
    const world = await interrupted(2)
    await rm(join(world.root, 'Фото.zip'))
    await writeTree(world.root, { 'Нова/1.txt': '1' })
    const { work, prepare } = await setup({}, world)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 1, missing: [['Фото.zip']] } })
  })

  test('another archive under the same name: only the difference goes', async () => {
    const world = await interrupted(3)
    const entries = ['Море/2.txt', 'Море/4.txt'].map((name) => ({ name, data: name }))
    const zip = buildZip([...entries, { name: '1.txt', data: 'інше' }].map(utf8))
    await writeTree(world.root, { 'Фото.zip': zip })
    const { work, reaches, telegram, chat } = await setup({}, world)
    work.goOn()
    await reaches('plan')
    expect(work.state()).toMatchObject({
      plan: { fileCount: 3, sentFiles: 1, changed: [], missing: [] },
    })
    work.begin(chat.id)
    await reaches('finished')
    expect(telegram.messagesIn(chat.id, 'Море').map(({ name }) => name)).toEqual(['2.txt', '4.txt'])
    expect(telegram.messagesIn(chat.id, 'Фото').map(({ name }) => name)).toEqual(['1.txt'])
  })

  test('a folder with new files does not leave until they are sent', async () => {
    const world = await makeWorld()
    await rm(join(world.root, 'Фото.zip'))
    const first = await setup({}, world)
    await first.prepare()
    await writeTree(world.root, { 'Дача/нове.txt': 'н' })
    first.work.begin(world.chat.id)
    await first.reaches('finished')
    expect(first.work.state()).toMatchObject({
      progress: { sources: [{ moved: false, reason: 'changed' }, { moved: true }] },
    })
    await first.work.cancel()

    const { work, prepare, reaches, telegram, chat } = await setup({}, world)
    await prepare()
    expect(work.state()).toMatchObject({ plan: { fileCount: 2, sentFiles: 1 } })
    work.begin(chat.id)
    await reaches('finished')
    expect(telegram.messagesIn(chat.id, 'Дача').map(({ name }) => name)).toEqual([
      '3.txt',
      'нове.txt',
    ])
    await expect(readdir(world.root)).resolves.toEqual(['_done', '_temp'])
  })

  test('an unreadable journal is not a reason to hide the window', async () => {
    const { work } = await setup({
      journal: () => {
        throw new Error('file is not a database')
      },
    })
    await expect(work.unfinished()).resolves.toBeNull()
  })
})

test('going on that is cancelled while the plan is made never begins to send', async () => {
  const world = await makeWorld()
  const first = await setup({}, world)
  await first.prepare()
  world.telegram.failNext('send', new SignedOutError())
  first.work.begin(world.chat.id)
  await first.reaches('finished')
  await first.work.stop()

  /** Cancels right after the given look into the journal; there are looks up to the very end. */
  const goOnUntil = async (number: number) => {
    let looks = 0
    let wasMoving = false
    let stopped = null as Promise<void> | null
    const load = world.journal.load.bind(world.journal)
    const journal: typeof world.journal = Object.create(world.journal) as typeof world.journal
    journal.load = (...args) =>
      new Proxy(load(...args), {
        get: (known, key) => {
          looks += 1
          if (looks === number)
            queueMicrotask(() => {
              wasMoving = work.isMoving()
              stopped = work.stop()
            })
          return Reflect.get(known, key) as unknown
        },
      })
    const { work, states } = await setup({ journal: () => journal, pause: forever }, world)
    work.goOn()
    await vi.waitFor(() => expect(stopped).not.toBeNull(), { interval: 1 })
    await stopped
    return { wasMoving, steps: states.map(({ step }) => step) }
  }
  let number = 1
  for (; ; number += 1) {
    const { wasMoving, steps } = await goOnUntil(number)
    if (wasMoving) break
    expect(steps, `look ${number}`).not.toContain('moving')
  }
  expect(number).toBeGreaterThan(3)
})
