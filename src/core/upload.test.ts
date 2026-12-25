import { createHash } from 'node:crypto'
import { appendFile, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { FakeTelegram } from '../testing/fake-telegram'
import { buildMovie } from '../testing/movie'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { LocalFiles } from './local-files'
import { planFolder } from './plan-folder'
import {
  ConnectionLostError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
  type TelegramChat,
} from './telegram'
import type { UploadProgress } from './types'
import { uploadPlan, type UploadDeps } from './upload'
import { uploadRules } from './upload-rules'

/** Stands for a small picture made of any photo. */
const PREVIEW = [1, 2, 3]

type Tree = Record<string, string | Uint8Array>

async function setup(tree: Tree, chatChanges: Partial<TelegramChat> = {}) {
  const dir = await makeTempDir()
  await writeTree(dir, { 'temp/': '', 'root/': '' })
  const root = join(dir, 'root')
  const temp = join(dir, 'temp')
  await writeTree(root, tree)

  const telegram = new FakeTelegram()
  const chat = telegram.addChat(chatChanges)
  const progress: UploadProgress[] = []
  const pauses: number[] = []
  const { plan } = await planFolder({ path: root, name: 'Архів' }, uploadRules())
  const files = new LocalFiles(temp)
  let nextRandomId = 1n

  const upload = async (deps: Partial<UploadDeps> = {}, signal = new AbortController().signal) => {
    try {
      return await uploadPlan(
        { chatId: chat.id, plan },
        {
          telegram,
          files,
          randomIdFor: () => nextRandomId++,
          makePreview: () => Promise.resolve(new Uint8Array(PREVIEW)),
          makeThumbnail: () => Promise.resolve(null),
          onProgress: (state) => progress.push(state),
          pause: (ms) => {
            pauses.push(ms)
            return Promise.resolve()
          },
          ...deps,
        },
        signal,
      )
    } finally {
      await files.close()
    }
  }
  /** What the topic looks like: captions as they are, files by name. */
  const topic = (title: string) =>
    telegram.messagesIn(chat.id, title).map(({ text, name }) => text ?? name)
  return { root, temp, telegram, chat, plan, progress, pauses, upload, topic }
}

const TREE: Tree = {
  'Подорожі/10.txt': 'десять',
  'Подорожі/2.txt': 'два',
  'Подорожі/Львів/день.txt': 'день',
  'Подорожі/Львів/Ніч/їжак.pdf': 'їжак',
  'Документи/паспорт.pdf': 'паспорт',
  'просто.txt': 'корінь',
}

describe('the order', () => {
  test('messages come exactly as planned', async () => {
    const { upload, topic, plan, telegram, chat } = await setup(TREE)
    await expect(upload()).resolves.toEqual({
      sentFiles: 6,
      failed: [],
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
    for (const { title, messages } of plan.topics) {
      expect(topic(title)).toEqual(
        messages.map((message) => (message.kind === 'caption' ? message.text : message.file.name)),
      )
    }
    expect(telegram.topicsOf(chat.id).map(({ title }) => title)).toEqual([
      'General',
      ...plan.topics.map(({ title }) => title),
    ])
  })

  test('a file arrives byte for byte under its own name', async () => {
    const big = new Uint8Array(1_300_000).map((_, index) => index % 251)
    const name = 'Звіт «Їжа й ґанок».bin'
    const { upload, telegram, chat, root } = await setup({ [`Тека/${name}`]: big })
    await upload()
    const [message] = telegram.messagesIn(chat.id, 'Тека')
    const onDisk = await readFile(join(root, 'Тека', name))
    expect(message).toMatchObject({
      kind: 'document',
      name,
      size: big.length,
      sha256: createHash('sha256').update(onDisk).digest('hex'),
    })
  })

  test('files from a ZIP go the same way and leave nothing on the disk', async () => {
    const zip = buildZip([
      { name: 'Фото/Море/хвиля.txt', data: 'хвиля', flags: UTF8_FLAG },
      { name: 'Фото/я.txt', data: 'я', flags: UTF8_FLAG },
      { name: 'Інше/ні.txt', data: 'ні', flags: UTF8_FLAG },
    ])
    const { upload, topic, temp } = await setup({ 'архів.zip': zip })
    await expect(upload()).resolves.toMatchObject({ sentFiles: 3, failed: [] })
    expect(topic('Фото')).toEqual(['я.txt', '📁 Море', 'хвиля.txt'])
    expect(topic('Інше')).toEqual(['ні.txt'])
    await expect(readdir(temp)).resolves.toEqual([])
  })

  test('a second upload goes to the same topics', async () => {
    const { upload, telegram, chat } = await setup({ 'А/1.txt': '1' })
    await upload()
    await upload()
    expect(telegram.topicsOf(chat.id)).toHaveLength(2)
    expect(telegram.messagesIn(chat.id, 'А')).toHaveLength(2)
  })
})

describe('a group that does not fit', () => {
  test.each([
    [{ kind: 'channel', hasTopics: false }, 'channel'],
    [{ kind: 'basic-group', hasTopics: false }, 'basic-group'],
    [{ hasTopics: false }, 'topics-off'],
    [{ canManageTopics: false }, 'no-topic-rights'],
    [{ canSendFiles: false }, 'no-file-rights'],
  ] as const)('the upload does not start: %o', async (changes, stoppedBy) => {
    const { upload, telegram } = await setup(TREE, changes)
    await expect(upload()).resolves.toEqual({
      sentFiles: 0,
      failed: [],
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
      randomIdFor: () => {
        if (telegram.messagesIn(chat.id, 'А').length > 0) {
          telegram.updateChat(chat.id, { canSendFiles: false })
        }
        return BigInt(telegram.calls.length)
      },
    })
    expect(report).toEqual({
      sentFiles: 1,
      failed: [],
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
      failed: [{ path: ['Документи', 'паспорт.pdf'], reason: 'topic-closed' }],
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
      randomIdFor: () => {
        const { id } = telegram.topicsOf(chat.id).find(({ title }) => title === 'А') ?? { id: 0 }
        if (topic('А').length === 1) telegram.closeTopic(chat.id, id)
        return BigInt(telegram.calls.length)
      },
    })
    expect(report).toEqual({
      sentFiles: 2,
      failed: ['2.txt', '3.txt'].map((name) => ({ path: ['А', name], reason: 'topic-closed' })),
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
      failed: [{ path: ['А', '1.txt'], reason: 'refused' }],
    })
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
      failed: [
        { path: ['А', '1.txt'], reason: 'changed' },
        { path: ['А', 'Б', '3.txt'], reason: 'missing' },
      ],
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
    const { upload, telegram, chat } = await setup({ 'А/1.jpg': '1' })
    telegram.failNext('send', new ConnectionLostError())
    const asked: string[] = []
    await upload({
      randomIdFor: (_message, part) => {
        asked.push(part)
        return part === 'preview' ? 10n : 11n
      },
    })
    expect(asked).toEqual(['preview', 'main'])
    expect(telegram.messagesIn(chat.id, 'А').map(({ randomId }) => randomId)).toEqual([10n, 11n])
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

  test('an ended session stops the upload', async () => {
    const { upload, telegram } = await setup(TREE)
    telegram.failNext('send', new SignedOutError())
    await expect(upload()).resolves.toMatchObject({ stoppedBy: 'signed-out' })
  })

  test('a cancelled upload sends nothing more', async () => {
    const { upload, telegram, topic, temp } = await setup(TREE)
    const controller = new AbortController()
    telegram.failNext('send', new FloodWaitError(5))
    const pause = () => {
      controller.abort()
      return Promise.resolve()
    }
    await expect(upload({ pause }, controller.signal)).rejects.toThrow('aborted')
    expect(topic('Документи')).toEqual([])
    await expect(readdir(temp)).resolves.toEqual([])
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
    filesDone: 0,
    bytesDone: 0,
    current: null,
    wait: null,
  })
  // A part of the first file is on the server, but the file is not finished yet.
  expect(progress).toContainEqual(
    expect.objectContaining({
      filesDone: 0,
      bytesDone: 524_288,
      current: { topic: 'А', folder: [], name: '1.txt' },
    }),
  )
  expect(progress).toContainEqual(
    expect.objectContaining({ current: { topic: 'А', folder: ['Б'], name: '2.txt' } }),
  )
  expect(progress.at(-1)).toMatchObject({ filesDone: 3, bytesDone: 1_200_005, current: null })
  const bytes = progress.map(({ filesDone }) => filesDone)
  expect(bytes).toEqual(bytes.toSorted((a, b) => a - b))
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
