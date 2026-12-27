import { createHash } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import {
  ConnectionLostError,
  DuplicateMessageError,
  FloodWaitError,
  type OutgoingContent,
} from '../core/telegram'
import { FakeTelegram } from './fake-telegram'
import { bytesContent } from '../core/bytes-content'

function setup() {
  const telegram = new FakeTelegram()
  const chat = telegram.addChat()
  const topic = telegram.addTopic(chat.id, { title: 'Фото' })
  const send = (content: OutgoingContent, randomId: bigint, topicId = topic.id) =>
    telegram.send({ chatId: chat.id, topicId, randomId, content })
  const sendText = (text: string, randomId: bigint) => send({ kind: 'text', text }, randomId)
  return { telegram, chat, topic, send, sendText }
}

test('a topic keeps captions, previews and originals in the order they were sent', async () => {
  const { telegram, chat, send, sendText } = setup()
  const original = Buffer.from('original bytes')
  const upload = (name: string, bytes: Uint8Array) => telegram.upload(bytesContent(name, bytes))

  await send(
    {
      kind: 'video',
      file: await upload('a.mp4', Buffer.from('v')),
      info: { width: 1, height: 1, duration: 1, canStream: true },
      thumbnail: null,
    },
    1n,
  )
  await sendText('📁 2020 / День народження', 2n)
  await send({ kind: 'photo', file: await upload('торт.jpg', Buffer.from('small')) }, 3n)
  await send({ kind: 'document', file: await upload('торт.jpg', original) }, 4n)

  expect(telegram.messagesIn(chat.id, 'Фото')).toMatchObject([
    { kind: 'video', name: 'a.mp4' },
    { kind: 'text', text: '📁 2020 / День народження' },
    { kind: 'photo' },
    {
      kind: 'document',
      name: 'торт.jpg',
      size: original.length,
      sha256: createHash('sha256').update(original).digest('hex'),
    },
  ])
})

test('messages of different topics do not mix', async () => {
  const { telegram, chat, send, sendText } = setup()
  const other = await telegram.createTopic(chat.id, 'Відео')
  await sendText('one', 1n)
  await send({ kind: 'text', text: 'two' }, 2n, other.id)
  expect(telegram.messagesIn(chat.id, 'Фото')).toMatchObject([{ text: 'one' }])
  expect(telegram.messagesIn(chat.id, 'Відео')).toMatchObject([{ text: 'two' }])
})

describe('protection from duplicates', () => {
  test('a repeat with the same number is refused and leaves one message', async () => {
    const { telegram, chat, sendText } = setup()
    await sendText('one', 1n)
    await expect(sendText('one', 1n)).rejects.toThrow(DuplicateMessageError)
    expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(1)
  })

  test('a lost answer: the message is there, and the repeat says so', async () => {
    const { telegram, chat, sendText } = setup()
    telegram.loseNextAnswer('send')
    await expect(sendText('one', 1n)).rejects.toThrow(ConnectionLostError)
    await expect(sendText('one', 1n)).rejects.toThrow(DuplicateMessageError)
    expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(1)
  })

  test('a lost request: nothing is there, and the repeat works', async () => {
    const { telegram, chat, sendText } = setup()
    telegram.failNext('send', new ConnectionLostError())
    await expect(sendText('one', 1n)).rejects.toThrow(ConnectionLostError)
    await sendText('one', 1n)
    expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(1)
  })

  test('the history of a topic shows what arrived after a message, and whose it is', async () => {
    const { telegram, chat, topic, send, sendText } = setup()
    const { messageId } = await sendText('📁 2020', 1n)
    const file = await telegram.upload(bytesContent('a.pdf', Buffer.from('pdf')))
    await send({ kind: 'document', file }, 2n)
    telegram.addForeignMessage(chat.id, topic.id, { kind: 'photo' })
    await expect(telegram.messagesAfter(chat.id, topic.id, 0)).resolves.toMatchObject([
      { isMine: true, content: { kind: 'text', text: '📁 2020' } },
      { isMine: true, content: { kind: 'file', name: 'a.pdf', size: 3 } },
      { isMine: false, content: { kind: 'photo' } },
    ])
    await expect(telegram.messagesAfter(chat.id, topic.id, messageId)).resolves.toHaveLength(2)
  })
})

test('FLOOD_WAIT refuses once and changes nothing', async () => {
  const { telegram, chat, sendText } = setup()
  telegram.failNext('send', new FloodWaitError(7))
  await expect(sendText('one', 1n)).rejects.toMatchObject({ seconds: 7 })
  expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(0)
  await sendText('one', 1n)
  expect(telegram.messagesIn(chat.id, 'Фото')).toHaveLength(1)
})

describe('chats that cannot take the upload', () => {
  test.each([
    ['a channel', { kind: 'channel', hasTopics: false }, 'CHANNEL_FORUM_MISSING'],
    ['topics are off', { hasTopics: false }, 'CHANNEL_FORUM_MISSING'],
    ['no right to manage topics', { canManageTopics: false }, 'CHAT_ADMIN_REQUIRED'],
  ] as const)('%s', async (_name, changes, code) => {
    const telegram = new FakeTelegram()
    const chat = telegram.addChat(changes)
    await expect(telegram.createTopic(chat.id, 'Фото')).rejects.toMatchObject({ code })
  })

  test('no right to write', async () => {
    const { telegram, chat, sendText } = setup()
    telegram.updateChat(chat.id, { canSendFiles: false })
    await expect(sendText('one', 1n)).rejects.toMatchObject({ code: 'CHAT_WRITE_FORBIDDEN' })
  })

  test('a chat the account has left', async () => {
    const { telegram, chat } = setup()
    telegram.removeChat(chat.id)
    await expect(telegram.getChat(chat.id)).resolves.toBeNull()
    await expect(telegram.listTopics(chat.id)).rejects.toMatchObject({ code: 'CHANNEL_PRIVATE' })
  })
})

describe('topics', () => {
  test('a closed or a missing topic takes no messages', async () => {
    const { telegram, chat, topic, send, sendText } = setup()
    telegram.closeTopic(chat.id, topic.id)
    await expect(sendText('one', 1n)).rejects.toMatchObject({ code: 'TOPIC_CLOSED' })
    await expect(send({ kind: 'text', text: 'one' }, 2n, 9999)).rejects.toMatchObject({
      code: 'TOPIC_DELETED',
    })
  })

  test('all pages of a long list are returned', async () => {
    const { telegram, chat } = setup()
    for (let index = 0; index < 250; index += 1) telegram.addTopic(chat.id, { title: `${index}` })
    await expect(telegram.listTopics(chat.id)).resolves.toHaveLength(252)
    expect(telegram.calls.filter((method) => method === 'listTopics')).toHaveLength(3)
  })

  test.each(['', 'я'.repeat(129)])('a wrong title is refused %#', async (title) => {
    const { telegram, chat } = setup()
    await expect(telegram.createTopic(chat.id, title)).rejects.toMatchObject({
      code: 'TOPIC_TITLE_INVALID',
    })
  })
})

describe('upload', () => {
  test('reports progress and the request to slow down', async () => {
    const { telegram } = setup()
    const onProgress = vi.fn()
    const onWait = vi.fn()
    telegram.slowDownNextUpload(5)
    const bytes = Buffer.alloc(700 * 1024)
    await telegram.upload(bytesContent('a.bin', bytes), { onProgress, onWait })
    expect(onProgress.mock.calls).toEqual([[512 * 1024], [700 * 1024]])
    expect(onWait).toHaveBeenCalledExactlyOnceWith(5)
  })

  test('a file shorter than promised is refused', async () => {
    const { telegram } = setup()
    const file = { ...bytesContent('a.bin', Buffer.from('abc')), size: 10 }
    await expect(telegram.upload(file)).rejects.toMatchObject({ code: 'FILE_PARTS_INVALID' })
  })

  test('a cancelled upload stops', async () => {
    const { telegram } = setup()
    const signal = AbortSignal.abort(new Error('stop'))
    await expect(
      telegram.upload(bytesContent('a.bin', Buffer.from('abc')), { signal }),
    ).rejects.toThrow('stop')
  })
})
