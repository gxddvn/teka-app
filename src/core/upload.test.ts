import { createHash } from 'node:crypto'
import { appendFile, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, test, vi } from 'vitest'
import { type Language } from '../shared/language'
import { partsHint, TEXTS } from '../shared/texts'
import { eventually } from '../testing/eventually'
import { FakeCloud } from '../testing/fake-cloud'
import { FakeTelegram } from '../testing/fake-telegram'
import { buildMovie } from '../testing/movie'
import { memoryRecord } from '../testing/memory-record'
import { memoryJournal } from '../testing/state'
import { listTree, makeTempDir, pathIn, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { DoneFolder } from './done-folder'
import { plannedTopics } from './plan'
import { prepareFolder } from './prepare'
import {
  ConnectionLostError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
  type TelegramChat,
} from './telegram'
import { TempFolder } from './temp-folder'
import type { UploadProgress } from './types'
import { newJob, refreshPlan, uploadPlan, type UploadDeps } from './upload'
import type { MessagePart } from './upload-journal'
import { uploadRules, type UploadRules } from './upload-rules'

/** Stands for a small picture made of any photo. */
const PREVIEW = [1, 2, 3]

type Tree = Record<string, string | Uint8Array>

async function setup(
  tree: Tree,
  chatChanges: Partial<TelegramChat> = {},
  changes: Partial<UploadRules> = {},
  inCloud: string[] = [],
) {
  const rules = { ...uploadRules(), ...changes }
  const root = await makeTempDir()
  await writeTree(root, tree)
  const cloud = new FakeCloud()
  await cloud.takeAway(...inCloud.map((path) => join(root, path)))

  const telegram = new FakeTelegram()
  const chat = telegram.addChat(chatChanges)
  const progress: UploadProgress[] = []
  const pauses: number[] = []
  const temp = new TempFolder(root, memoryRecord())
  const prepared = await prepareFolder(
    { path: root, name: 'Архів' },
    { rules, temp, cloud, freeSpace: () => Promise.resolve(1e12) },
  )
  if (!prepared.ok) throw new Error('No space')
  const { plan } = prepared
  const done = new DoneFolder(root)
  const job = newJob(chat.id, plan)
  const journal = memoryJournal()

  const upload = (deps: Partial<UploadDeps> = {}, signal = new AbortController().signal) => {
    const left = job.plan.sources.filter((_source, index) => !job.outcomes[index]?.moved)
    return uploadPlan(
      job,
      journal.begin(root, chat.id, left),
      {
        telegram,
        finishSource: (source, sent) => done.take(source, sent),
        makePreview: () => Promise.resolve(new Uint8Array(PREVIEW)),
        makeThumbnail: () => Promise.resolve(null),
        cloud,
        partSize: rules.partSize,
        describeParts: ({ name, size, parts }) => ({
          text: `${name}: ${size} / ${parts}`,
          variants: [],
        }),
        onProgress: (state) => progress.push(state),
        pause: (ms) => {
          pauses.push(ms)
          return Promise.resolve()
        },
        ...deps,
      },
      signal,
    )
  }
  const retry = async () => {
    job.plan = await refreshPlan(job, rules)
    return upload()
  }
  /** What the topic looks like: captions as they are, files by name. */
  const topic = (title: string) =>
    telegram.messagesIn(chat.id, title).map(({ text, name }) => text ?? name)
  /** What is left in the root, without the folders of the app. */
  const inRoot = async () => (await listTree(root)).filter((path) => !path.startsWith('_'))
  /** What the disk says about a message right now: files by place, `part` for photos. */
  const written = (place: string, part: MessagePart = 'main') =>
    journal
      .load(root, chat.id)
      .sources.flatMap(({ files }) => files)
      .find((file) => file.place === place)?.messages[part]
  return {
    root,
    cloud,
    telegram,
    chat,
    plan,
    job,
    progress,
    pauses,
    upload,
    retry,
    topic,
    inRoot,
    written,
  }
}

const TREE: Tree = {
  'Подорожі/10.txt': 'десять',
  'Подорожі/2.txt': 'два',
  'Подорожі/Львів/день.txt': 'день',
  'Подорожі/Львів/Ніч/їжак.pdf': 'їжак',
  'Документи/паспорт.pdf': 'паспорт',
  'просто.txt': 'корінь',
}

/** How a report names the files of the tree. */
const EVERYTHING = [
  ['Документи', 'паспорт.pdf'],
  ['Подорожі', '2.txt'],
  ['Подорожі', '10.txt'],
  ['Подорожі', 'Львів', 'день.txt'],
  ['Подорожі', 'Львів', 'Ніч', 'їжак.pdf'],
  ['Архів', 'просто.txt'],
]

describe('the order', () => {
  test('messages come exactly as planned', async () => {
    const { upload, topic, plan } = await setup(TREE)
    await expect(upload()).resolves.toEqual({
      sentFiles: 6,
      recalledFiles: 0,
      failed: [],
      waiting: [],
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: null,
    })
    expect(topic('Подорожі')).toEqual([
      '2.txt',
      '10.txt',
      '📁 Львів',
      'день.txt',
      '📁 Львів / Ніч',
      'їжак.pdf',
    ])
    for (const { title, messages } of plannedTopics(plan)) {
      expect(topic(title)).toEqual(
        messages.map((message) => (message.kind === 'caption' ? message.text : message.file.name)),
      )
    }
  })

  test('goes from the last topic to the first one', async () => {
    const zip = (...names: string[]) =>
      buildZip(names.map((name) => ({ name, data: name, flags: UTF8_FLAG })))
    const { upload, telegram, chat } = await setup({
      ...TREE,
      'Сімʼя.zip': zip('лист.txt', 'Весілля/а.txt', 'Відпустка/б.txt'),
      'Квартира.zip': zip('план.txt'),
    })
    await upload()
    // Telegram puts the topic with the newest message on top.
    const lastMessage = (title: string) => telegram.messagesIn(chat.id, title).at(-1)?.id ?? 0
    const titles = telegram.topicsOf(chat.id).map(({ title }) => title)
    expect(titles.toSorted((a, b) => lastMessage(b) - lastMessage(a))).toEqual([
      'Квартира',
      'Сімʼя',
      'Весілля',
      'Відпустка',
      'Документи',
      'Подорожі',
      'Архів',
      'General',
    ])
  })

  test('a file arrives byte for byte under its own name', async () => {
    const big = new Uint8Array(1_300_000).map((_, index) => index % 251)
    const name = 'Звіт «Їжа й ґанок».bin'
    const { upload, telegram, chat, root } = await setup({ [`Тека/${name}`]: big })
    await upload()
    const [message] = telegram.messagesIn(chat.id, 'Тека')
    const onDisk = await readFile(join(root, '_done/Тека', name))
    expect(message).toMatchObject({
      kind: 'document',
      name,
      size: big.length,
      sha256: createHash('sha256').update(onDisk).digest('hex'),
    })
  })

  test('files from a ZIP go the same way', async () => {
    const zip = buildZip([
      { name: 'Фото/Море/хвиля.txt', data: 'хвиля', flags: UTF8_FLAG },
      { name: 'Фото/я.txt', data: 'я', flags: UTF8_FLAG },
      { name: 'Інше/ні.txt', data: 'ні', flags: UTF8_FLAG },
    ])
    const { upload, topic } = await setup({ 'архів.zip': zip })
    await expect(upload()).resolves.toMatchObject({ sentFiles: 3, failed: [] })
    expect(topic('Фото')).toEqual(['я.txt', '📁 Море', 'хвиля.txt'])
    expect(topic('Інше')).toEqual(['ні.txt'])
  })

  test('a topic that is already in the group gets more files', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.txt': '1' })
    telegram.addTopic(chat.id, { title: 'А' })
    await upload()
    expect(telegram.topicsOf(chat.id)).toHaveLength(2)
    expect(telegram.messagesIn(chat.id, 'А')).toHaveLength(1)
  })
})

describe('what is left on the disk', () => {
  test('everything that is in Telegram leaves the root', async () => {
    const { upload, root, inRoot, progress, job } = await setup(TREE)
    await upload()
    await expect(inRoot()).resolves.toEqual([])
    await expect(listTree(join(root, '_done'))).resolves.toEqual(Object.keys(TREE).sort())
    expect(job.outcomes).toEqual([{ moved: true }, { moved: true }, { moved: true }])
    // Sources are finished from the last one to the first one, too.
    expect(progress).toContainEqual(
      expect.objectContaining({ sources: [null, null, { moved: true }] }),
    )
  })

  test('a source with a file that did not get through stays, the others leave', async () => {
    const { upload, telegram, inRoot, job } = await setup({ 'А/1.txt': '1', 'Б/2.txt': '2' })
    telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
    await upload()
    await expect(inRoot()).resolves.toEqual(['Б/2.txt'])
    expect(job.outcomes).toEqual([{ moved: true }, { moved: false, reason: 'not-all-sent' }])
  })
})

describe('another attempt', () => {
  test('sends only what did not get through and finishes the source', async () => {
    const { upload, retry, telegram, topic, inRoot, progress } = await setup({
      'А/0.txt': '0',
      'А/Б/1.txt': '1',
      'А/Б/2.txt': '22',
      'В/3.txt': '3',
    })
    let count = 0
    const report = await upload({
      onMessage: () => {
        count += 1
        if (count === 5) telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
      },
    })
    expect(report).toMatchObject({
      sentFiles: 3,
      failed: [{ path: ['А', 'Б', '2.txt'], reason: 'refused' }],
    })
    progress.length = 0

    await expect(retry()).resolves.toMatchObject({ sentFiles: 4, failed: [], stoppedBy: null })
    // The caption is still the last one in the topic.
    expect(topic('А')).toEqual(['0.txt', '📁 Б', '1.txt', '2.txt'])
    expect(topic('В')).toEqual(['3.txt'])
    await expect(inRoot()).resolves.toEqual([])
    // The progress goes on from where it was.
    expect(progress[0]).toMatchObject({ fileCount: 4, size: 5, done: { files: 3, bytes: 3 } })
    expect(progress.at(-1)).toMatchObject({ done: { files: 4, bytes: 5 } })
  })

  test('repeats the caption when files of another folder have come after it', async () => {
    const { upload, retry, topic, root } = await setup({ 'А/Б/1.txt': '1', 'А/В/2.txt': '2' })
    await rename(join(root, 'А/Б/1.txt'), join(root, 'А/Б/0.txt'))
    await upload()
    await rename(join(root, 'А/Б/0.txt'), join(root, 'А/Б/1.txt'))
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2 })
    expect(topic('А')).toEqual(['📁 Б', '📁 В', '2.txt', '📁 Б', '1.txt'])
  })

  test('takes the new version of a changed file', async () => {
    const { upload, retry, telegram, chat, root, inRoot } = await setup({
      'А/1.txt': '1',
      'А/2.txt': '2',
    })
    await appendFile(join(root, 'А/1.txt'), ' і ще')
    await expect(upload()).resolves.toMatchObject({ failed: [{ reason: 'changed' }] })
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(telegram.messagesIn(chat.id, 'А').at(-1)).toMatchObject({ name: '1.txt', size: 9 })
    await expect(inRoot()).resolves.toEqual([])
  })

  test('does not take a changed file from an archive: the archive has another one', async () => {
    const zip = buildZip([{ name: '1.txt', data: '1' }])
    const { upload, retry, root, inRoot } = await setup({ 'А.zip': zip })
    await appendFile(join(root, '_temp/А/1.txt'), '!')
    await upload()
    await expect(retry()).resolves.toMatchObject({ sentFiles: 0, failed: [{ reason: 'changed' }] })
    await expect(inRoot()).resolves.toEqual(['А.zip'])
  })

  test('goes on after the upload was stopped', async () => {
    const { upload, retry, telegram, topic, inRoot } = await setup(TREE)
    telegram.failNext('upload', new SignedOutError())
    await expect(upload()).resolves.toMatchObject({ sentFiles: 0, stoppedBy: 'signed-out' })
    await expect(retry()).resolves.toMatchObject({ sentFiles: 6, stoppedBy: null })
    expect(topic('Подорожі')).toHaveLength(6)
    await expect(inRoot()).resolves.toEqual([])
  })
})

describe('a file over the limit', () => {
  const LIMIT = { maxFileSize: 10, partSize: 4 }
  const BIG = 'абвгдеє'
  const NAMES = ['а.bin.001', 'а.bin.002', 'а.bin.003', 'а.bin.004']
  const NOTE = 'а.bin: 14 / 4'
  const start = (tree: Tree = { 'А/а.bin': BIG, 'А/я.txt': 'я' }) => setup(tree, {}, LIMIT)
  const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')

  test('goes in pieces under a note, and together they are the same file', async () => {
    const { upload, telegram, chat, topic, inRoot, progress } = await start()
    const bytes: Buffer[] = []
    const send = telegram.upload.bind(telegram)
    telegram.upload = (file, options) =>
      send(
        {
          ...file,
          read: async (into) => {
            const length = await file.read(into)
            bytes.push(Buffer.from(into.subarray(0, length)))
            return length
          },
        },
        options,
      )
    await expect(upload()).resolves.toMatchObject({ sentFiles: 2, failed: [], waiting: [] })
    expect(topic('А')).toEqual([NOTE, ...NAMES, 'я.txt'])
    expect(telegram.messagesIn(chat.id, 'А').map(({ size }) => size)).toEqual([
      undefined,
      4,
      4,
      4,
      2,
      2,
    ])
    expect(sha256(Buffer.concat(bytes.slice(0, -2)))).toBe(sha256(BIG))
    await expect(inRoot()).resolves.toEqual([])

    // It is one file for the owner, and its bytes only grow.
    expect(progress[0]).toMatchObject({ fileCount: 2, size: 16 })
    const seen = progress.map(({ done }) => done.bytes)
    expect(seen).toEqual(seen.toSorted((a, b) => a - b))
    expect(progress.at(-1)?.done).toEqual({ files: 2, bytes: 16 })
  })

  test('stays on the disk until the last piece is there, and then only that one goes', async () => {
    const { upload, retry, telegram, topic, inRoot, written, progress } = await start()
    let count = 0
    const refuseThird: Partial<UploadDeps> = {
      onMessage: () => {
        count += 1
        if (count === 4) telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
      },
    }
    await expect(upload(refuseThird)).resolves.toMatchObject({
      sentFiles: 1,
      failed: [{ path: ['А', 'а.bin'], reason: 'refused' }],
    })
    expect(topic('А')).toEqual([NOTE, NAMES[0], NAMES[1], 'я.txt'])
    await expect(inRoot()).resolves.toEqual(['А/а.bin', 'А/я.txt'])
    expect(written('а.bin')?.status).toBe('failed')

    progress.length = 0
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(topic('А')).toEqual([NOTE, NAMES[0], NAMES[1], 'я.txt', NAMES[2], NAMES[3]])
    await expect(inRoot()).resolves.toEqual([])
    expect(progress.at(-1)?.done).toEqual({ files: 2, bytes: 16 })
  })

  test.each([1, 2, 3, 4, 5])('a lost answer to message %i makes no second one', async (number) => {
    const { upload, telegram, topic } = await start()
    let count = 0
    await upload({
      onMessage: () => {
        count += 1
        if (count !== number) return
        telegram.loseNextAnswer('send')
        telegram.forgetRandomIds()
      },
    })
    expect(topic('А')).toEqual([NOTE, ...NAMES, 'я.txt'])
  })

  describe('and the owner changes the language during a break', () => {
    const inLanguage = (name: Language): Pick<UploadDeps, 'describeParts'> => ({
      describeParts: (file) => partsHint(name, file),
    })
    const noteIn = (name: Language) => partsHint(name, { name: 'а.bin', size: 14, parts: 4 }).text

    /** The app dies when the message is in Telegram, and only the answer is on its way. */
    const dieAfterMessage = (telegram: FakeTelegram, number: number) => {
      const controller = new AbortController()
      let count = 0
      const deps: Partial<UploadDeps> = {
        onMessage: () => {
          count += 1
          if (count === number) telegram.loseNextAnswer('send')
        },
        pause: (_ms, signal) => {
          controller.abort()
          return Promise.reject(signal.reason as Error)
        },
      }
      return { deps, signal: controller.signal }
    }

    test.each<[Language, Language, string]>([
      ['uk', 'en', 'has forgotten the numbers of messages'],
      ['en', 'uk', 'has forgotten the numbers of messages'],
      ['uk', 'en', 'remembers the numbers'],
    ])('the note in %s is not repeated in %s when Telegram %s', async (before, after, server) => {
      const { upload, telegram, topic, inRoot } = await start()
      const { deps, signal } = dieAfterMessage(telegram, 1)
      await expect(upload({ ...deps, ...inLanguage(before) }, signal)).rejects.toThrow()
      expect(topic('А')).toEqual([noteIn(before)])

      if (server !== 'remembers the numbers') telegram.forgetRandomIds()
      await expect(upload(inLanguage(after))).resolves.toMatchObject({ sentFiles: 2, failed: [] })
      expect(topic('А')).toEqual([noteIn(before), ...NAMES, 'я.txt'])
      await expect(inRoot()).resolves.toEqual([])
    })

    test('nor after Teka 1.0.0, which explained it only for a Mac', async () => {
      const { upload, telegram, topic, inRoot } = await start()
      const { deps, signal } = dieAfterMessage(telegram, 1)
      const old = TEXTS.mac.uk.inTopic.partsOfFirstVersion({ name: 'а.bin', size: 14, parts: 4 })
      const describeParts = () => ({ text: old, variants: [old] })
      await expect(upload({ ...deps, describeParts }, signal)).rejects.toThrow()
      telegram.forgetRandomIds()
      await expect(upload(inLanguage('en'))).resolves.toMatchObject({ sentFiles: 2, failed: [] })
      expect(topic('А')).toEqual([old, ...NAMES, 'я.txt'])
      await expect(inRoot()).resolves.toEqual([])
    })

    test.each([2, 3, 4, 5, 6])('nothing goes twice after a break at message %i', async (number) => {
      const { upload, telegram, topic, inRoot } = await start()
      const { deps, signal } = dieAfterMessage(telegram, number)
      await expect(upload({ ...deps, ...inLanguage('uk') }, signal)).rejects.toThrow()
      telegram.forgetRandomIds()
      await expect(upload(inLanguage('en'))).resolves.toMatchObject({ sentFiles: 2, failed: [] })
      expect(topic('А')).toEqual([noteIn('uk'), ...NAMES, 'я.txt'])
      await expect(inRoot()).resolves.toEqual([])
    })

    test('a note that has not arrived goes in the new language', async () => {
      const { upload, telegram, topic } = await start()
      const { deps, signal } = dieAfterMessage(telegram, 1)
      const fail = () => telegram.failNext('send', new ConnectionLostError())
      await expect(
        upload({ ...deps, ...inLanguage('uk'), onMessage: fail }, signal),
      ).rejects.toThrow()
      expect(topic('А')).toEqual([])
      await upload(inLanguage('en'))
      expect(topic('А')).toEqual([noteIn('en'), ...NAMES, 'я.txt'])
    })
  })

  test('goes even when Telegram does not take the note', async () => {
    const { upload, telegram, topic, inRoot } = await start()
    telegram.failNext('send', new TelegramRefusal('MESSAGE_TOO_LONG'))
    await expect(upload()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(topic('А')).toEqual([...NAMES, 'я.txt'])
    await expect(inRoot()).resolves.toEqual([])
  })

  test('that changes between two pieces is not joined from two versions', async () => {
    const { upload, retry, telegram, topic, root, inRoot } = await start()
    let count = 0
    const change: Partial<UploadDeps> = {
      passGate: async () => {
        count += 1
        if (count === 4) await appendFile(join(root, 'А/а.bin'), 'ж')
      },
    }
    const report = await upload(change)
    expect(report.failed).toEqual([{ path: ['А', 'а.bin'], reason: 'changed' }])
    const before = topic('А').length
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    // The new version goes from the start, under a note of its own.
    expect(topic('А').slice(before)).toEqual(['а.bin: 16 / 4', ...NAMES])
    expect(telegram.calls.filter((name) => name === 'createTopic')).toHaveLength(1)
    await expect(inRoot()).resolves.toEqual([])
  })

  test('is sent whole again when its topic was deleted in the middle', async () => {
    const { upload, retry, telegram, chat, topic } = await start({ 'А/а.bin': BIG })
    let count = 0
    await upload({
      onMessage: () => {
        count += 1
        if (count === 4) telegram.failNext('send', new SignedOutError())
      },
    })
    expect(topic('А')).toHaveLength(3)
    telegram.deleteTopic(chat.id, telegram.topicsOf(chat.id).at(-1)?.id ?? 0)
    await expect(retry()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(topic('А')).toEqual([NOTE, ...NAMES])
  })
})

test('a pause holds the next message and the next part of a file', async () => {
  const { upload, telegram, topic, progress } = await setup({
    'А/1.txt': 'x'.repeat(1_200_000),
    'А/2.txt': '2',
  })
  let passes = 0
  const waiting = Promise.withResolvers<undefined>()
  const result = upload({
    // One pass for the message and two for the parts of the file that are already read.
    passGate: () => {
      passes += 1
      return passes === 4 ? waiting.promise : Promise.resolve()
    },
  })
  await eventually(() => expect(passes).toBe(4))
  expect(topic('А')).toEqual([])
  expect(progress.at(-1)?.done).toEqual({ files: 0, bytes: 1_048_576 })
  expect(telegram.calls).not.toContain('send')
  waiting.resolve(undefined)
  await expect(result).resolves.toMatchObject({ sentFiles: 2 })
  expect(topic('А')).toEqual(['1.txt', '2.txt'])
})

describe('the next file', () => {
  const tree = { 'А/1.txt': 'один', 'А/2.txt': 'два', 'А/3.txt': 'три', 'А/4.txt': 'чотири' }

  /** Holds every message until it is let go, and tells which files have gone to the server. */
  function holdMessages(telegram: FakeTelegram) {
    const loaded: string[] = []
    let atOnce = 0
    let mostAtOnce = 0
    const load = telegram.upload.bind(telegram)
    telegram.upload = async (file, options) => {
      loaded.push(file.name)
      mostAtOnce = Math.max(mostAtOnce, (atOnce += 1))
      try {
        return await load(file, options)
      } finally {
        atOnce -= 1
      }
    }
    const held: (() => void)[] = []
    const send = telegram.send.bind(telegram)
    telegram.send = async (message, options) => {
      await new Promise<void>((resolve, reject) => {
        held.push(resolve)
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
      return send(message, options)
    }
    const release = async (count: number) => {
      for (let done = 0; done < count; done += 1) {
        await eventually(() => expect(held).not.toEqual([]))
        held.shift()?.()
      }
    }
    return { loaded, held, release, mostAtOnce: () => mostAtOnce }
  }

  test('goes to the server while the messages of this one wait, but only that one', async () => {
    const { upload, telegram, topic } = await setup(tree)
    const { loaded, held, release, mostAtOnce } = holdMessages(telegram)
    const result = upload()
    await eventually(() => expect(loaded).toEqual(['1.txt', '2.txt']))
    await eventually(() => expect(held).toHaveLength(1))
    expect(topic('А')).toEqual([])
    await release(1)
    await eventually(() => expect(loaded).toEqual(['1.txt', '2.txt', '3.txt']))
    expect(topic('А')).toEqual(['1.txt'])
    await release(3)
    await expect(result).resolves.toMatchObject({ sentFiles: 4 })
    expect(topic('А')).toEqual(['1.txt', '2.txt', '3.txt', '4.txt'])
    expect(loaded).toEqual(['1.txt', '2.txt', '3.txt', '4.txt'])
    expect(mostAtOnce()).toBe(1)
  })

  test('has its trouble only when its turn comes', async () => {
    const { upload, telegram, topic, root, progress } = await setup(tree)
    const { loaded, release } = holdMessages(telegram)
    await rm(join(root, 'А/2.txt'))
    const result = upload()
    await release(1)
    await eventually(() => expect(loaded).toContain('3.txt'))
    expect(topic('А')).toEqual(['1.txt'])
    await release(2)
    await expect(result).resolves.toMatchObject({
      sentFiles: 3,
      failed: [{ path: ['А', '2.txt'], reason: 'missing' }],
    })
    expect(topic('А')).toEqual(['1.txt', '3.txt', '4.txt'])
    expect(progress.at(-1)).toMatchObject({ done: { files: 4 } })
  })

  test('is dropped together with the topic, and its bytes are not counted twice', async () => {
    const { upload, telegram, chat, progress, plan } = await setup({ ...tree, 'Б/5.txt': 'пʼять' })
    const send = telegram.send.bind(telegram)
    telegram.send = (message, options) => {
      const { content } = message
      if (content.kind !== 'text' && content.file.name === '2.txt') {
        const { id = 0 } = telegram.topicsOf(chat.id).find(({ title }) => title === 'А') ?? {}
        telegram.closeTopic(chat.id, id)
      }
      return send(message, options)
    }
    const { failed, sentFiles } = await upload()
    expect(sentFiles).toBe(2)
    expect(failed.map(({ path, reason }) => [path.at(-1), reason])).toEqual([
      ['2.txt', 'topic-closed'],
      ['3.txt', 'topic-closed'],
      ['4.txt', 'topic-closed'],
    ])
    const size = plannedTopics(plan).reduce((sum, topic) => sum + topic.size, 0)
    expect(progress.at(-1)?.done).toEqual({ files: 5, bytes: size })
  })

  test('is left alone after a cancel', async () => {
    const { upload, telegram, topic } = await setup(tree)
    const { loaded, held } = holdMessages(telegram)
    const controller = new AbortController()
    const result = upload({}, controller.signal)
    await eventually(() => expect(loaded).toEqual(['1.txt', '2.txt']))
    await eventually(() => expect(held).toHaveLength(1))
    controller.abort()
    await expect(result).rejects.toThrow('aborted')
    expect(loaded).toEqual(['1.txt', '2.txt'])
    expect(topic('А')).toEqual([])
  })

  test('waits for its turn when it goes in pieces or is only in iCloud', async () => {
    const { upload, telegram, cloud, root } = await setup(
      { 'А/1.txt': '1', 'А/2.txt': 'x'.repeat(25), 'А/3.txt': '3', 'А/4.txt': '4' },
      {},
      { maxFileSize: 20, partSize: 10 },
      ['А/4.txt'],
    )
    const steps: string[] = []
    const load = telegram.upload.bind(telegram)
    telegram.upload = (file, options) => (steps.push(`+${file.name}`), load(file, options))
    const send = telegram.send.bind(telegram)
    telegram.send = (message, options) => {
      steps.push(message.content.kind === 'text' ? 'note' : message.content.file.name)
      return send(message, options)
    }
    const download = vi.spyOn(cloud, 'download').mockImplementation(async (path) => {
      steps.push(pathIn(root, path))
      await cloud.bring(path)
    })
    await expect(upload()).resolves.toMatchObject({ sentFiles: 4 })
    expect(download).toHaveBeenCalledOnce()
    expect(steps).toEqual([
      ...['+1.txt', '1.txt', 'note'],
      ...['+2.txt.001', '2.txt.001', '+2.txt.002', '2.txt.002', '+2.txt.003', '2.txt.003'],
      ...['+3.txt', '3.txt', 'А/4.txt', '+4.txt', '4.txt'],
    ])
  })
})

test('the speed and the time left are known once something has gone', async () => {
  const { upload, telegram, progress } = await setup({
    'А/1.txt': '1',
    'А/2.txt': '2',
    'А/3.txt': '3',
  })
  const phases = new Set<string>()
  const load = telegram.upload.bind(telegram)
  telegram.upload = async (file, options) => {
    await sleep(400)
    return load(file, options)
  }
  await upload({ messageGap: 500, pause: (ms) => sleep(ms), onPhase: (phase) => phases.add(phase) })
  expect(progress[0]?.pace).toBeNull()
  const pace = progress.findLast(({ pace }) => pace !== null)?.pace
  expect(pace?.bytesPerSecond).toBeGreaterThan(0)
  expect(pace?.secondsLeft).toBeLessThanOrEqual(1.5)
  expect(phases).toEqual(new Set(['upload', 'gap', 'send']))
})

describe('a group that does not fit', () => {
  test.each([
    [{ kind: 'channel', hasTopics: false }, 'channel'],
    [{ isMine: false }, 'not-mine'],
    [{ kind: 'basic-group', hasTopics: false }, 'basic-group'],
    [{ hasTopics: false }, 'topics-off'],
    [{ canManageTopics: false }, 'no-topic-rights'],
    [{ canSendFiles: false }, 'no-file-rights'],
  ] as const)('the upload does not start: %o', async (changes, stoppedBy) => {
    const { upload, telegram } = await setup(TREE, changes)
    await expect(upload()).resolves.toEqual({
      sentFiles: 0,
      recalledFiles: 0,
      failed: [],
      waiting: EVERYTHING,
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy,
    })
    expect(telegram.calls).toEqual(['getChat'])
  })

  test('the same when the account has left it', async () => {
    const { upload, telegram, chat } = await setup(TREE)
    telegram.removeChat(chat.id)
    await expect(upload()).resolves.toMatchObject({ stoppedBy: 'chat-gone' })
  })

  test('rights that disappear in the middle end the upload', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.txt': '1', 'А/2.txt': '2' })
    const report = await upload({
      onMessage: () => {
        if (telegram.messagesIn(chat.id, 'А').length > 0) {
          telegram.updateChat(chat.id, { canSendFiles: false })
        }
      },
    })
    expect(report).toEqual({
      sentFiles: 1,
      recalledFiles: 0,
      failed: [],
      waiting: [['А', '2.txt']],
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: 'no-file-rights',
    })
  })
})

describe('problems with topics', () => {
  test('files of a closed one stay, the rest goes', async () => {
    const { upload, telegram, chat, topic } = await setup(TREE)
    telegram.addTopic(chat.id, { title: 'Документи', isClosed: true })
    await expect(upload()).resolves.toEqual({
      sentFiles: 5,
      recalledFiles: 0,
      failed: [{ path: ['Документи', 'паспорт.pdf'], reason: 'topic-closed' }],
      waiting: [],
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: null,
    })
    expect(topic('Документи')).toEqual([])
  })

  test('one that is closed in the middle loses only its rest', async () => {
    const { upload, telegram, chat, topic } = await setup({
      'А/1.txt': '1',
      'А/2.txt': '2',
      'А/3.txt': '3',
      'Б/4.txt': '4',
    })
    const report = await upload({
      onMessage: () => {
        const { id } = telegram.topicsOf(chat.id).find(({ title }) => title === 'А') ?? { id: 0 }
        if (topic('А').length === 1) telegram.closeTopic(chat.id, id)
      },
    })
    expect(report).toEqual({
      sentFiles: 2,
      recalledFiles: 0,
      failed: ['2.txt', '3.txt'].map((name) => ({ path: ['А', name], reason: 'topic-closed' })),
      waiting: [],
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: null,
    })
  })

  test('one that Telegram does not let make loses its files, the rest goes', async () => {
    const { upload, telegram } = await setup({ 'А/1.txt': '1', 'Б/2.txt': '2' })
    telegram.failNext('createTopic', new TelegramRefusal('TOPICS_LIMIT'))
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [{ path: ['Б', '2.txt'], reason: 'refused' }],
    })
  })
})

describe('a topic that has got some of its files before', () => {
  async function halfSent() {
    const world = await setup({ 'А/1.txt': '1', 'А/2.txt': '2' })
    const { upload, telegram, chat } = world
    await upload({
      onMessage: () => {
        if (telegram.messagesIn(chat.id, 'А').length === 1) {
          telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
        }
      },
    })
    expect(telegram.messagesIn(chat.id, 'А')).toHaveLength(1)
    return { ...world, topicId: telegram.topicsOf(chat.id).at(-1)?.id ?? 0 }
  }

  test('gets the rest even under another name', async () => {
    const { retry, telegram, chat, topic, topicId } = await halfSent()
    telegram.renameTopic(chat.id, topicId, 'Дача 2019')
    telegram.addTopic(chat.id, { title: 'А' })
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(topic('Дача 2019')).toEqual(['1.txt', '2.txt'])
    expect(topic('А')).toEqual([])
  })

  test('is filled from the start after it was deleted', async () => {
    const { retry, telegram, chat, topic, topicId, inRoot, progress } = await halfSent()
    telegram.deleteTopic(chat.id, topicId)
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(topic('А')).toEqual(['1.txt', '2.txt'])
    expect(progress.at(-1)?.done).toEqual({ files: 2, bytes: 2 })
    await expect(inRoot()).resolves.toEqual([])
  })

  test('is looked at even when all its files were sent: they may be gone with it', async () => {
    const { upload, telegram, chat, topic, root, inRoot } = await setup({ 'А/Б/1.jpg': '1' })
    await upload({ finishSource: () => Promise.resolve({ moved: false, reason: 'move-failed' }) })
    telegram.deleteTopic(chat.id, telegram.topicsOf(chat.id).at(-1)?.id ?? 0)
    await expect(readFile(join(root, 'А/Б/1.jpg'))).resolves.toBeTruthy()
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(topic('А')).toEqual(['📁 Б', 'preview.jpg', '1.jpg'])
    await expect(inRoot()).resolves.toEqual([])
  })

  test('loses the rest when it was closed', async () => {
    const { retry, telegram, chat, topicId, inRoot } = await halfSent()
    telegram.closeTopic(chat.id, topicId)
    await expect(retry()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [{ path: ['А', '2.txt'], reason: 'topic-closed' }],
    })
    await expect(inRoot()).resolves.toEqual(['А/1.txt', 'А/2.txt'])
  })
})

describe('problems with files', () => {
  test('a changed and a missing one are skipped and named', async () => {
    const { upload, root, topic } = await setup({
      'А/1.txt': '1',
      'А/2.txt': '2',
      'А/Б/3.txt': '3',
      'А/4.txt': '4',
    })
    await appendFile(join(root, 'А/1.txt'), 'ще')
    await rm(join(root, 'А/Б/3.txt'))
    await expect(upload()).resolves.toEqual({
      sentFiles: 2,
      recalledFiles: 0,
      failed: [
        { path: ['А', '1.txt'], reason: 'changed' },
        { path: ['А', 'Б', '3.txt'], reason: 'missing' },
      ],
      waiting: [],
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: null,
    })
    expect(topic('А')).toEqual(['2.txt', '4.txt', '📁 Б'])
  })

  test('one that Telegram refuses is skipped', async () => {
    const { upload, telegram, topic } = await setup({ 'А/1.txt': '1', 'А/2.txt': '2' })
    telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [{ path: ['А', '1.txt'], reason: 'refused' }],
      waiting: [],
      changed: [],
      withoutPreview: [],
      withoutCaption: [],
      stoppedBy: null,
    })
    expect(topic('А')).toEqual(['2.txt'])
  })

  test('several refusals in a row mean that the reason is not in the files', async () => {
    const { upload, telegram } = await setup(
      Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`А/${String(index)}.txt`, 'x'])),
    )
    for (let count = 0; count < 9; count += 1) {
      telegram.failNext('send', new TelegramRefusal('USER_RESTRICTED'))
    }
    const report = await upload()
    expect(report).toMatchObject({ sentFiles: 0, stoppedBy: 'refused' })
    expect(telegram.calls.filter((method) => method === 'send')).toHaveLength(3)
  })

  test('three that Telegram never takes do not hold the others forever', async () => {
    const names = Array.from({ length: 6 }, (_, index) => `${String(index)}.txt`)
    const { upload, retry, telegram, topic } = await setup(
      Object.fromEntries(names.map((name) => [`А/${name}`, 'x'])),
    )
    const send = telegram.send.bind(telegram)
    telegram.send = (message, options) => {
      const { content } = message
      const isBad = content.kind !== 'text' && /[012]/.test(content.file.name)
      if (isBad) return Promise.reject(new TelegramRefusal('MEDIA_INVALID'))
      return send(message, options)
    }
    await expect(upload()).resolves.toMatchObject({ sentFiles: 0, stoppedBy: 'refused' })
    await expect(retry()).resolves.toMatchObject({ sentFiles: 3, stoppedBy: null })
    expect(topic('А')).toEqual(['3.txt', '4.txt', '5.txt'])
  })
})

describe('files that are only in iCloud', () => {
  const tree = { 'А/1.txt': 'один', 'А/2.txt': 'два', 'А/3.jpg': 'три' }
  const start = () => setup(tree, {}, {}, ['А/1.txt', 'А/3.jpg'])

  test('come one by one, each before its turn, and go as they were', async () => {
    const { upload, telegram, chat, cloud, root, progress, inRoot } = await start()
    const seen: string[][] = []
    const send = telegram.send.bind(telegram)
    telegram.send = (...args) => {
      seen.push(cloud.asked.map((path) => pathIn(root, path)))
      return send(...args)
    }
    await expect(upload()).resolves.toMatchObject({ sentFiles: 3, failed: [] })
    expect(seen).toEqual([['А/1.txt'], ['А/1.txt'], ['А/1.txt', 'А/3.jpg'], ['А/1.txt', 'А/3.jpg']])
    expect(telegram.messagesIn(chat.id, 'А')[0]).toMatchObject({
      name: '1.txt',
      sha256: createHash('sha256').update('один').digest('hex'),
    })
    const waits = progress.filter(({ wait }) => wait?.reason === 'icloud')
    expect(new Set(waits.map(({ current }) => current?.name))).toEqual(new Set(['1.txt', '3.jpg']))
    expect(progress.at(-1)?.wait).toBeNull()
    await expect(inRoot()).resolves.toEqual([])
  })

  test('that iCloud does not give are named, the rest goes, and the folder stays', async () => {
    const { upload, retry, cloud, topic, inRoot } = await start()
    cloud.isReachable = false
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [
        { path: ['А', '1.txt'], reason: 'not-downloaded' },
        { path: ['А', '3.jpg'], reason: 'not-downloaded' },
      ],
      stoppedBy: null,
    })
    expect(topic('А')).toEqual(['2.txt'])
    await expect(inRoot()).resolves.toHaveLength(3)

    cloud.isReachable = true
    await expect(retry()).resolves.toMatchObject({ sentFiles: 3, failed: [] })
    await expect(inRoot()).resolves.toEqual([])
  })

  test('that have disappeared are called missing', async () => {
    const { upload, cloud, root } = await start()
    await rm(join(root, 'А/1.txt'))
    cloud.isReachable = false
    const { failed } = await upload()
    expect(failed[0]).toEqual({ path: ['А', '1.txt'], reason: 'missing' })
  })

  test('do not hold the app: a cancel ends the wait at once', async () => {
    const { upload, topic } = await start()
    const controller = new AbortController()
    const download = vi.fn<NonNullable<UploadDeps['cloud']>['download']>(
      (_path, _size, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    const work = upload({ cloud: { download } }, controller.signal)
    await eventually(() => expect(download).toHaveBeenCalledOnce())
    controller.abort()
    await expect(work).rejects.toThrow('aborted')
    expect(topic('А')).toEqual([])
  })
})

describe('what is on the disk', () => {
  test('the intent is there before the message leaves, the result right after the answer', async () => {
    const { upload, telegram, written } = await setup({ 'А/1.jpg': '1', 'А/2.txt': '2' })
    const original = telegram.send.bind(telegram)
    const seen: unknown[] = []
    const look = () =>
      [written('1.jpg', 'preview'), written('1.jpg'), written('2.txt')].map((m) => m?.status)
    telegram.send = async (message, options) => {
      const state = [written('1.jpg', 'preview'), written('1.jpg'), written('2.txt')]
      expect(state.find((item) => item?.status === 'sending')?.randomId).toBe(message.randomId)
      seen.push(look())
      return original(message, options)
    }
    await upload({ finishSource: () => Promise.resolve({ moved: false, reason: 'move-failed' }) })
    expect(seen).toEqual([
      ['sending', 'waiting', 'waiting'],
      ['done', 'sending', 'waiting'],
      ['done', 'done', 'sending'],
    ])
    expect(look()).toEqual(['done', 'done', 'done'])
  })

  test('a message whose answer was lost stays «sending» and keeps its number', async () => {
    const { upload, telegram, written } = await setup({ 'А/1.txt': '1' })
    const before = written('1.txt')
    const send = vi.spyOn(telegram, 'send').mockRejectedValue(new Error('the app is gone'))
    await expect(upload()).rejects.toThrow('gone')
    expect(before).toBeUndefined()
    expect(written('1.txt')).toMatchObject({
      status: 'sending',
      randomId: send.mock.calls[0]?.[0].randomId,
    })
    await expect(upload()).rejects.toThrow('gone')
    expect(send.mock.calls[1]?.[0].randomId).toBe(send.mock.calls[0]?.[0].randomId)
  })

  test('a refused message is «failed» and gets a new number the next time', async () => {
    const { upload, retry, telegram, written } = await setup({ 'А/1.txt': '1' })
    const send = vi.spyOn(telegram, 'send')
    telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
    await upload()
    expect(written('1.txt')?.status).toBe('failed')
    await expect(retry()).resolves.toMatchObject({ sentFiles: 1 })
    expect(send.mock.calls[1]?.[0].randomId).not.toBe(send.mock.calls[0]?.[0].randomId)
  })

  test('files that had no chance are «failed», a photo without a picture is «skipped»', async () => {
    const { upload, telegram, chat, written } = await setup({ 'А/1.txt': '1', 'Б/2.jpg': '2' })
    telegram.addTopic(chat.id, { title: 'А', isClosed: true })
    await upload({
      makePreview: () => Promise.resolve(null),
      finishSource: () => Promise.resolve({ moved: false, reason: 'not-all-sent' }),
    })
    expect(written('1.txt')?.status).toBe('failed')
    expect(written('2.jpg', 'preview')?.status).toBe('skipped')
    expect(written('2.jpg')?.status).toBe('done')
  })
})

describe('a message whose fate nobody knows', () => {
  const KINDS: [string, Tree, number][] = [
    ['a caption', { 'А/Б/1.txt': '1' }, 1],
    ['a document', { 'А/Б/1.txt': '1' }, 2],
    ['a picture of a photo', { 'А/Б/1.jpg': '1' }, 2],
    ['the original of a photo', { 'А/Б/1.jpg': '1' }, 3],
    ['a video', { 'А/Б/1.mp4': buildMovie({ width: 1280, height: 720, duration: 3 }) }, 2],
  ]

  /** Breaks everything at a message: before it reaches Telegram or right after. */
  function breakAt(telegram: FakeTelegram, target: number, isAccepted: boolean) {
    const send = telegram.send.bind(telegram)
    let count = 0
    telegram.send = async (...args) => {
      count += 1
      if (count !== target) return send(...args)
      if (isAccepted) await send(...args)
      telegram.send = send
      throw new Error('the app is gone')
    }
  }

  describe.each([true, false])('it did arrive: %s', (isAccepted) => {
    test.each(KINDS)('%s is there exactly once after a crash', async (_what, tree, target) => {
      const whole = await setup(tree)
      await whole.upload()
      const { upload, telegram, topic, inRoot } = await setup(tree)
      breakAt(telegram, target, isAccepted)
      await expect(upload()).rejects.toThrow('gone')
      // So much time has passed that the number alone does not help any more.
      telegram.forgetRandomIds()
      const uploads = telegram.calls.filter((method) => method === 'upload').length
      await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
      expect(topic('А')).toEqual(whole.topic('А'))
      await expect(inRoot()).resolves.toEqual([])
      // The bytes do not travel once more only to find that out.
      const isMain = target === whole.topic('А').length
      const again = telegram.calls.filter((method) => method === 'upload').length - uploads
      if (isAccepted && isMain) expect(again).toBe(0)
    })
  })

  test('the number helps when the topic cannot be read', async () => {
    const { upload, telegram, topic } = await setup({ 'А/1.txt': '1' })
    breakAt(telegram, 1, true)
    await expect(upload()).rejects.toThrow('gone')
    telegram.messagesAfter = () => Promise.reject(new TelegramRefusal('MSG_ID_INVALID'))
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(topic('А')).toEqual(['1.txt'])
  })

  test('a file that was deleted after a crash goes again, though its number is known', async () => {
    const { upload, telegram, chat, topic, inRoot } = await setup({ 'А/1.txt': '1' })
    breakAt(telegram, 1, true)
    await expect(upload()).rejects.toThrow('gone')
    telegram.deleteMessage(chat.id, telegram.messagesIn(chat.id, 'А')[0]?.id ?? 0)
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(topic('А')).toEqual(['1.txt'])
    await expect(inRoot()).resolves.toEqual([])
  })

  test('is not sent twice when Telegram shows the file under another name', async () => {
    const { upload, telegram, topic } = await setup({ 'А/1.txt': '1' })
    breakAt(telegram, 1, true)
    await expect(upload()).rejects.toThrow('gone')
    const messagesAfter = telegram.messagesAfter.bind(telegram)
    telegram.messagesAfter = async (...args) =>
      (await messagesAfter(...args)).map((message) =>
        message.content.kind === 'file'
          ? { ...message, content: { ...message.content, name: '1_.txt' } }
          : message,
      )
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(topic('А')).toEqual(['1.txt'])
  })

  test('is not taken for a twin that came right before it', async () => {
    // An archive and a folder of one name share a topic.
    const zip = buildZip([{ name: 'IMG.txt', data: '1' }])
    const { upload, telegram, topic } = await setup({ 'А.zip': zip, 'А/IMG.txt': '2' })
    const messagesAfter = telegram.messagesAfter.bind(telegram)
    // The first one is known only by its number, and the second one never gets there.
    telegram.messagesAfter = () => Promise.resolve([])
    telegram.loseNextAnswer('send')
    const first = upload({
      onMessage: () => {
        if (topic('А').length === 1) breakAt(telegram, 1, false)
      },
    })
    await expect(first).rejects.toThrow('gone')
    expect(topic('А')).toEqual(['IMG.txt'])
    telegram.messagesAfter = messagesAfter
    await expect(upload()).resolves.toMatchObject({ sentFiles: 2 })
    expect(topic('А')).toEqual(['IMG.txt', 'IMG.txt'])
  })

  test('is not taken for a twin that was sent later', async () => {
    const { upload, retry, telegram, topic } = await setup({ 'А/Б/IMG.txt': '1', 'А/IMG.txt': '2' })
    // The first file never gets an answer and never arrives, the second one does.
    for (let count = 0; count < 8; count += 1) telegram.failNext('send', new ConnectionLostError())
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [{ reason: 'refused' }] })
    expect(topic('А')).toEqual(['📁 Б', 'IMG.txt'])
    await expect(retry()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(topic('А')).toEqual(['📁 Б', 'IMG.txt', 'IMG.txt'])
  })

  test('is not taken for a message of somebody else', async () => {
    const { upload, telegram, chat, topic } = await setup({ 'А/1.txt': '1' })
    breakAt(telegram, 1, false)
    await expect(upload()).rejects.toThrow('gone')
    const topicId = telegram.topicsOf(chat.id).at(-1)?.id ?? 0
    telegram.addForeignMessage(chat.id, topicId, { kind: 'document', name: '1.txt', size: 1 })
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1 })
    expect(topic('А')).toEqual(['1.txt', '1.txt'])
  })

  test('a long break in the middle of a run does not double it either', async () => {
    const { upload, telegram, topic } = await setup({ 'А/1.jpg': '1', 'А/2.txt': '2' })
    const send = telegram.send.bind(telegram)
    telegram.send = async (...args) => {
      telegram.send = send
      await send(...args)
      telegram.forgetRandomIds()
      throw new ConnectionLostError()
    }
    await expect(upload()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(topic('А')).toEqual(['preview.jpg', '1.jpg', '2.txt'])
  })
})

describe('photos', () => {
  const kinds = (telegram: FakeTelegram, chat: TelegramChat) =>
    telegram.messagesIn(chat.id, 'А').map(({ kind, size }) => [kind, size])

  test('go as a pair, the original right under the picture', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.jpg': '1111', 'А/2.HEIC': '22' })
    await expect(upload()).resolves.toMatchObject({ sentFiles: 2, withoutPreview: [] })
    expect(kinds(telegram, chat)).toEqual([
      ['photo', 3],
      ['document', 4],
      ['photo', 3],
      ['document', 2],
    ])
  })

  test('both messages of a pair have their own number, which does not change in a repeat', async () => {
    const { upload, telegram } = await setup({ 'А/1.jpg': '1' })
    const send = vi.spyOn(telegram, 'send')
    telegram.failNext('send', new ConnectionLostError())
    await upload()
    const [first, repeat, main] = send.mock.calls.map(([{ randomId }]) => randomId)
    expect(repeat).toBe(first)
    expect(main).not.toBe(first)
  })

  test('without a picture only the original goes, and the report says so', async () => {
    const { upload, telegram, chat } = await setup({ 'А/Б/1.jpg': '1' })
    const report = await upload({ makePreview: () => Promise.resolve(null) })
    expect(report).toMatchObject({
      sentFiles: 1,
      failed: [],
      withoutPreview: [['А', 'Б', '1.jpg']],
    })
    expect(kinds(telegram, chat).slice(1)).toEqual([['document', 1]])
  })

  test('the same when Telegram refuses the picture', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.jpg': '1' })
    telegram.failNext('send', new TelegramRefusal('PHOTO_INVALID_DIMENSIONS'))
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [],
      withoutPreview: [['А', '1.jpg']],
    })
    expect(kinds(telegram, chat)).toEqual([['document', 1]])
  })

  test('a photo that has changed leaves no lonely picture', async () => {
    const { upload, telegram, chat, root } = await setup({ 'А/1.jpg': '1' })
    await appendFile(join(root, 'А/1.jpg'), '2')
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 0,
      failed: [{ path: ['А', '1.jpg'], reason: 'changed' }],
    })
    expect(kinds(telegram, chat)).toEqual([])
  })
})

describe('videos', () => {
  const movie = buildMovie({ width: 1280, height: 720, duration: 3 })

  test('MP4 and MOV play in the chat, other formats go as files', async () => {
    const { upload, telegram, chat } = await setup({
      'А/1.mp4': movie,
      'А/2.MOV': movie,
      'А/3.avi': movie,
      'А/4.mkv': 'x',
    })
    await expect(upload()).resolves.toMatchObject({ sentFiles: 4, failed: [] })
    const messages = telegram.messagesIn(chat.id, 'А')
    expect(messages.map(({ kind, name }) => [kind, name])).toEqual([
      ['video', '1.mp4'],
      ['video', '2.MOV'],
      ['document', '3.avi'],
      ['document', '4.mkv'],
    ])
    const sha256 = createHash('sha256').update(movie).digest('hex')
    expect(messages[0]).toMatchObject({ size: movie.length, sha256 })
  })

  test('the player gets the size, the length and a thumbnail', async () => {
    const { upload, telegram } = await setup({ 'А/1.mp4': movie })
    const send = vi.spyOn(telegram, 'send')
    const thumbnail = new Uint8Array([5])
    await upload({ makeThumbnail: () => Promise.resolve(thumbnail) })
    expect(send.mock.calls[0]?.[0].content).toMatchObject({
      kind: 'video',
      info: { width: 1280, height: 720, duration: 3, canStream: true },
      thumbnail,
    })
  })

  test('one that cannot be played goes as a file', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.mp4': 'пошкоджене', 'А/2.mp4': movie })
    telegram.failNext('send', new ConnectionLostError())
    const send = vi.spyOn(telegram, 'send')
    await expect(upload()).resolves.toMatchObject({ sentFiles: 2, failed: [] })
    expect(telegram.messagesIn(chat.id, 'А').map(({ kind }) => kind)).toEqual(['document', 'video'])
    expect(send).toHaveBeenCalledTimes(3)
  })

  test('the same when Telegram does not take it as a video', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.mp4': movie })
    telegram.failNext('send', new TelegramRefusal('VIDEO_CONTENT_TYPE_INVALID'))
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(telegram.messagesIn(chat.id, 'А').map(({ kind }) => kind)).toEqual(['document'])
    expect(telegram.calls.filter((method) => method === 'upload')).toHaveLength(1)
  })

  test('one that did arrive, though Telegram never confirmed it, is not sent again as a file', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.mp4': movie })
    const send = telegram.send.bind(telegram)
    telegram.send = async (message, options) => {
      const answer = await send(message, options)
      if (message.content.kind === 'video') throw new TelegramRefusal('NO_ANSWER')
      return answer
    }
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(telegram.messagesIn(chat.id, 'А').map(({ kind }) => kind)).toEqual(['video'])
  })
})

describe('limits and the connection', () => {
  test('messages and new topics never follow each other faster than allowed', async () => {
    vi.useFakeTimers({ now: 0, toFake: ['Date'] })
    try {
      const { upload, telegram, chat } = await setup({
        'А/1.jpg': '1',
        'А/2.txt': '2',
        'Б/3.txt': '3',
      })
      const at: number[] = []
      for (const method of ['createTopic', 'send'] as const) {
        const original = telegram[method].bind(telegram) as (...args: unknown[]) => Promise<never>
        telegram[method] = (...args: unknown[]) => {
          at.push(Date.now())
          return original(...args)
        }
      }
      const pause = (ms: number) => {
        vi.setSystemTime(Date.now() + ms)
        return Promise.resolve()
      }
      await expect(upload({ messageGap: 1000, pause })).resolves.toMatchObject({ sentFiles: 3 })
      // Two topics, a photo with its preview and two files.
      expect(telegram.topicsOf(chat.id)).toHaveLength(3)
      expect(at).toEqual([0, 1000, 2000, 3000, 4000, 5000])
    } finally {
      vi.useRealTimers()
    }
  })

  test('time that a file took to upload counts too', async () => {
    vi.useFakeTimers({ now: 0, toFake: ['Date'] })
    try {
      const { upload, telegram, pauses } = await setup({ 'А/1.txt': '1', 'А/2.txt': '2' })
      const original = telegram.upload.bind(telegram)
      telegram.upload = (file, options) => {
        vi.setSystemTime(Date.now() + 700)
        return original(file, options)
      }
      await upload({ messageGap: 1000 })
      // The clock stands still during a pause here, so the second one is as long as the first.
      expect(pauses).toEqual([300, 300])
    } finally {
      vi.useRealTimers()
    }
  })

  test('waits exactly as long as Telegram asks and does not send the file again', async () => {
    const { upload, telegram, pauses, progress, topic } = await setup({ 'А/1.txt': '1' })
    telegram.failNext('send', new FloodWaitError(37))
    const before = Date.now()
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(pauses).toEqual([37_000])
    expect(topic('А')).toEqual(['1.txt'])
    expect(telegram.calls.filter((method) => method === 'upload')).toHaveLength(1)
    const until = progress.find(({ wait }) => wait?.reason === 'flood')?.wait?.until ?? 0
    expect(Math.round((until - before) / 1000)).toBe(37)
    expect(progress.at(-1)?.wait).toBeNull()
  })

  test('a break of the connection during an upload is shown until it is over', async () => {
    const { upload, telegram, progress } = await setup({ 'А/1.txt': '1' })
    const original = telegram.upload.bind(telegram)
    telegram.upload = (file, options) => {
      options?.onConnection?.(true)
      options?.onConnection?.(false)
      return original(file, options)
    }
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1 })
    const at = progress.findIndex(({ wait }) => wait?.reason === 'no-connection')
    expect(progress[at]?.wait).toEqual({ reason: 'no-connection', until: null })
    expect(progress[at + 1]?.wait).toBeNull()
  })

  test('a pause during an upload is shown too', async () => {
    const { upload, telegram, progress } = await setup({ 'А/1.txt': '1' })
    telegram.slowDownNextUpload(12)
    await upload()
    expect(progress.some(({ wait }) => wait?.reason === 'flood')).toBe(true)
  })

  test.each(['getChat', 'listTopics', 'createTopic', 'upload', 'send'] as const)(
    'a lost connection in %s is repeated, nothing is doubled',
    async (method) => {
      const { upload, telegram, chat, topic, pauses } = await setup(TREE)
      telegram.failNext(method, new ConnectionLostError())
      telegram.loseNextAnswer(method)
      await expect(upload()).resolves.toMatchObject({ sentFiles: 6, failed: [] })
      expect(pauses).toEqual([1000, 2000])
      expect(topic('Подорожі')).toHaveLength(6)
      expect(telegram.topicsOf(chat.id)).toHaveLength(4)
    },
  )

  test('waits longer and longer, but not more than a minute', async () => {
    const { upload, telegram, pauses } = await setup({ 'А/1.txt': '1' })
    for (let count = 0; count < 7; count += 1) telegram.failNext('send', new ConnectionLostError())
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1 })
    expect(pauses).toEqual([1, 2, 4, 8, 16, 32, 60].map((seconds) => seconds * 1000))
  })

  test('a file that never gets an answer does not hold the rest forever', async () => {
    const { upload, telegram, topic } = await setup({ 'А/1.txt': '1', 'А/2.txt': '2' })
    for (let count = 0; count < 8; count += 1) telegram.failNext('send', new ConnectionLostError())
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [{ path: ['А', '1.txt'], reason: 'refused' }],
    })
    expect(topic('А')).toEqual(['2.txt'])
  })

  describe('a break of five minutes', () => {
    const METHODS = ['getChat', 'listTopics', 'getTopic', 'createTopic', 'upload', 'send'] as const
    const FILES = {
      'А/1.jpg': '1',
      'А/Б/2.txt': '2',
      'В.zip': buildZip([{ name: '3', data: '3' }]),
    }

    /** The network goes away with the given request and comes back in five minutes. */
    async function withBreak(start: number, isAccepted: boolean) {
      const world = await setup(FILES)
      const { telegram, upload } = world
      let now = 0
      let calls = 0
      let end = Infinity
      for (const method of [...METHODS, 'messagesAfter'] as const) {
        const original = telegram[method].bind(telegram) as (...args: unknown[]) => Promise<unknown>
        const wrapped = async (...args: unknown[]) => {
          calls += 1
          if (calls === start) {
            end = now + 5 * 60_000
            if (isAccepted) await original(...args)
          }
          if (now < end && end !== Infinity) throw new ConnectionLostError()
          return original(...args)
        }
        Object.assign(telegram, { [method]: wrapped })
      }
      const report = await upload({
        pause: (ms) => {
          now += ms
          return Promise.resolve()
        },
      })
      return { ...world, report, calls }
    }

    test.each([true, false])(
      'leaves no failures, wherever it begins; the request got through: %s',
      async (isAccepted) => {
        const { calls: total } = await withBreak(0, isAccepted)
        expect(total).toBeGreaterThan(12)
        for (let start = 1; start <= total; start += 1) {
          const { report, topic, inRoot } = await withBreak(start, isAccepted)
          expect(report).toMatchObject({ sentFiles: 3, failed: [], stoppedBy: null })
          expect(report.withoutPreview).toEqual([])
          expect(report.withoutCaption).toEqual([])
          expect([topic('А'), topic('В')]).toEqual([
            ['preview.jpg', '1.jpg', '📁 Б', '2.txt'],
            ['3'],
          ])
          await expect(inRoot()).resolves.toEqual([])
        }
      },
    )
  })

  test('a network that is back right after a failure is not a reason to give up', async () => {
    const { upload, telegram, topic, pauses } = await setup({ 'А/1.txt': '1' })
    const getChat = telegram.getChat.bind(telegram)
    // Eight requests are lost, and the network is back exactly after the last of them.
    for (let count = 0; count < 8; count += 1) telegram.failNext('send', new ConnectionLostError())
    telegram.getChat = (...args) =>
      pauses.length > 0 && pauses.length < 7
        ? Promise.reject(new ConnectionLostError())
        : getChat(...args)
    await expect(upload()).resolves.toMatchObject({ sentFiles: 1, failed: [] })
    expect(pauses).toHaveLength(8)
    expect(topic('А')).toEqual(['1.txt'])
  })

  test.each([
    ['А/1.txt', ['1.txt']],
    ['А/1.jpg', ['preview.jpg', '1.jpg']],
  ])('%s is uploaded once more when the server has lost it', async (path, expected) => {
    const { upload, telegram, topic } = await setup({ [path]: '1' })
    telegram.failNext('send', new TelegramRefusal('FILE_PART_0_MISSING'))
    await expect(upload()).resolves.toMatchObject({
      sentFiles: 1,
      failed: [],
      withoutPreview: [],
    })
    expect(topic('А')).toEqual(expected)
  })

  test('an ended session stops the upload', async () => {
    const { upload, telegram } = await setup(TREE)
    telegram.failNext('send', new SignedOutError())
    await expect(upload()).resolves.toMatchObject({ stoppedBy: 'signed-out' })
  })

  test('a cancelled upload sends nothing more', async () => {
    const { upload, telegram, topic, inRoot } = await setup(TREE)
    const controller = new AbortController()
    telegram.failNext('send', new FloodWaitError(5))
    const pause = () => {
      controller.abort()
      return Promise.resolve()
    }
    await expect(upload({ pause }, controller.signal)).rejects.toThrow('aborted')
    expect(topic('Архів')).toEqual([])
    await expect(inRoot()).resolves.toHaveLength(6)
  })
})

test('the progress counts files and bytes up to the end', async () => {
  const { upload, progress, root } = await setup({
    'А/1.txt': 'x'.repeat(1_200_000),
    'А/Б/2.txt': '22',
    'А/3.txt': '333',
  })
  await rm(join(root, 'А/3.txt'))
  await upload()
  expect(progress[0]).toEqual({
    fileCount: 3,
    size: 1_200_005,
    done: { files: 0, bytes: 0 },
    topics: [{ files: 0, bytes: 0 }],
    sources: [null],
    current: null,
    wait: null,
    pace: null,
  })
  // A part of the first file is on the server, but the file is not finished yet.
  expect(progress).toContainEqual(
    expect.objectContaining({
      done: { files: 0, bytes: 524_288 },
      topics: [{ files: 0, bytes: 524_288 }],
      current: { topicId: 0, folder: [], name: '1.txt' },
    }),
  )
  expect(progress).toContainEqual(
    expect.objectContaining({ current: { topicId: 0, folder: ['Б'], name: '2.txt' } }),
  )
  expect(progress.at(-1)).toMatchObject({ done: { files: 3, bytes: 1_200_005 }, current: null })
  const files = progress.map(({ done }) => done.files)
  expect(files).toEqual(files.toSorted((a, b) => a - b))
})

test('a caption that is too long is cut, not refused', async () => {
  const folder = Array.from({ length: 20 }, () => 'ї'.repeat(250)).join('/')
  const zip = buildZip([
    { name: `А/${folder}/1.txt`, data: '1', flags: UTF8_FLAG },
    { name: 'Б/2.txt', data: '2', flags: UTF8_FLAG },
  ])
  const { upload, topic } = await setup({ 'а.zip': zip })
  await expect(upload()).resolves.toMatchObject({ sentFiles: 2, failed: [], stoppedBy: null })
  const [caption = ''] = topic('А')
  expect(caption.length).toBeLessThanOrEqual(4096)
  expect(caption.endsWith('…')).toBe(true)
})

test('a refused caption is named in the report, and its files still go', async () => {
  const { upload, telegram, topic } = await setup({ 'А/1.txt': '1', 'А/Б/2.txt': '2' })
  const send = telegram.send.bind(telegram)
  telegram.send = (message, options) =>
    message.content.kind === 'text'
      ? Promise.reject(new TelegramRefusal('MESSAGE_EMPTY'))
      : send(message, options)
  await expect(upload()).resolves.toMatchObject({
    sentFiles: 2,
    failed: [],
    withoutCaption: [['А', 'Б']],
  })
  expect(topic('А')).toEqual(['1.txt', '2.txt'])
})
