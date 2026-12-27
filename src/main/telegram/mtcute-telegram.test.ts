import { Long, type ConnectionState, type tl } from '@mtcute/node'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { FileProblemError } from '../../core/local-files'
import { ConnectionLostError, DuplicateMessageError } from '../../core/telegram'
import { bytesContent } from '../../core/bytes-content'
import { rpcError, stubClient } from '../../testing/stub-client'
import { MtcuteTelegram } from './mtcute-telegram'

/** The app sees a channel with id 5 under this number, as Telegram bots do. */
const markedId = (id: number) => -1000000000000 - id

function setup() {
  const stub = stubClient()
  return { ...stub, telegram: new MtcuteTelegram(stub.client) }
}

function channel(changes: Partial<tl.RawChannel> = {}): tl.RawChannel {
  return {
    _: 'channel',
    id: 5,
    accessHash: Long.fromNumber(77),
    title: 'Архів',
    photo: { _: 'chatPhotoEmpty' },
    date: 1,
    megagroup: true,
    forum: true,
    ...changes,
  }
}

function basicGroup(changes: Partial<tl.RawChat> = {}): tl.RawChat {
  return {
    _: 'chat',
    id: 9,
    title: 'Дача',
    photo: { _: 'chatPhotoEmpty' },
    participantsCount: 2,
    date: 1,
    version: 1,
    ...changes,
  }
}

/** One page of the chat list; the next page is empty, which ends the list. */
function dialogs(chats: (tl.RawChannel | tl.RawChat)[], users: tl.RawUser[] = []) {
  let isFirst = true
  return (): tl.messages.RawDialogs => {
    const peers: tl.TypePeer[] = isFirst
      ? [
          ...users.map(({ id }): tl.TypePeer => ({ _: 'peerUser', userId: id })),
          ...chats.map((chat): tl.TypePeer =>
            chat._ === 'chat'
              ? { _: 'peerChat', chatId: chat.id }
              : { _: 'peerChannel', channelId: chat.id },
          ),
        ]
      : []
    isFirst = false
    return {
      _: 'messages.dialogs',
      dialogs: peers.map((peer) => ({
        _: 'dialog',
        peer,
        topMessage: 0,
        readInboxMaxId: 0,
        readOutboxMaxId: 0,
        unreadCount: 0,
        unreadMentionsCount: 0,
        unreadReactionsCount: 0,
        unreadPollVotesCount: 0,
        notifySettings: { _: 'peerNotifySettings' },
      })),
      messages: [],
      chats,
      users,
    }
  }
}

const chatsOf = (...chats: tl.TypeChat[]): tl.messages.RawChats => ({ _: 'messages.chats', chats })
const nobody: Omit<tl.RawChatBannedRights, 'untilDate'> = { _: 'chatBannedRights' }

describe('the list of chats', () => {
  test('has groups and channels, but no private chats and nothing the account has left', async () => {
    const { respondWith, telegram } = setup()
    respondWith(
      'messages.getDialogs',
      dialogs(
        [
          channel({ id: 5, title: 'Архів' }),
          channel({ id: 6, title: 'Новини', megagroup: false, broadcast: true, forum: false }),
          basicGroup(),
          basicGroup({ id: 10, title: 'Стара', deactivated: true }),
          channel({ id: 7, title: 'Чужа', left: true }),
        ],
        [{ _: 'user', id: 1, firstName: 'Оля', accessHash: Long.fromNumber(1) }],
      ),
    )
    const chats = await telegram.listChats()
    expect(chats.map(({ id, title, kind, hasTopics }) => [id, title, kind, hasTopics])).toEqual([
      [markedId(5), 'Архів', 'supergroup', true],
      [markedId(6), 'Новини', 'channel', false],
      [-9, 'Дача', 'basic-group', false],
    ])
  })
})

test('tells an own group from the others, where even an admin is a guest', async () => {
  const { respondWith, telegram } = setup()
  const adminRights: tl.RawChatAdminRights = { _: 'chatAdminRights', manageTopics: true }
  respondWith(
    'messages.getDialogs',
    dialogs([
      channel({ id: 5, creator: true }),
      channel({ id: 6 }),
      channel({ id: 7, adminRights }),
      basicGroup({ id: 9, creator: true }),
      basicGroup({ id: 10 }),
    ]),
  )
  const chats = await telegram.listChats()
  expect(chats.map(({ isMine }) => isMine)).toEqual([true, false, false, true, false])
})

describe('rights in a group', () => {
  const adminRights = (changes: Partial<tl.RawChatAdminRights>): tl.RawChatAdminRights => ({
    _: 'chatAdminRights',
    ...changes,
  })

  test.each<[string, Partial<tl.RawChannel>, boolean, boolean]>([
    ['the owner may do everything', { creator: true }, true, true],
    ['a member of an open group', {}, true, true],
    ['an admin with topics', { adminRights: adminRights({ manageTopics: true }) }, true, true],
    ['an admin without topics', { adminRights: adminRights({ pinMessages: true }) }, false, true],
    [
      'topics are for admins only',
      { defaultBannedRights: { ...nobody, manageTopics: true, untilDate: 0 } },
      false,
      true,
    ],
    [
      'files are for admins only',
      { defaultBannedRights: { ...nobody, sendDocs: true, untilDate: 0 } },
      true,
      false,
    ],
    [
      'this account may not send photos',
      { bannedRights: { ...nobody, sendPhotos: true, untilDate: 0 } },
      true,
      false,
    ],
    [
      'the owner is free from the common limits',
      {
        creator: true,
        defaultBannedRights: { ...nobody, manageTopics: true, sendDocs: true, untilDate: 0 },
      },
      true,
      true,
    ],
  ])('%s', async (_name, changes, canManageTopics, canSendFiles) => {
    const { respondWith, telegram } = setup()
    respondWith('messages.getDialogs', dialogs([channel(changes)]))
    await expect(telegram.listChats()).resolves.toMatchObject([{ canManageTopics, canSendFiles }])
  })
})

describe('one chat by its id', () => {
  test('is found after a launch, when the library knows no chats yet', async () => {
    const { respondWith, telegram, requests } = setup()
    // Without the secret part of the address the server does not answer.
    respondWith('channels.getChannels', ({ id: [input] }) => {
      const isKnown = input?._ === 'inputChannel' && input.accessHash.eq(77)
      if (!isKnown) throw rpcError(400, 'CHANNEL_INVALID')
      return chatsOf(channel({ title: 'Нова назва' }))
    })
    respondWith('messages.getDialogs', dialogs([channel()]))
    await expect(telegram.getChat(markedId(5))).resolves.toMatchObject({ title: 'Нова назва' })
    expect(requests.map((request) => request._)).toContain('messages.getDialogs')
  })

  test('is null when the account is not there any more', async () => {
    const { respondWith, telegram } = setup()
    respondWith('channels.getChannels', () => {
      throw rpcError(400, 'CHANNEL_INVALID')
    })
    respondWith('messages.getDialogs', dialogs([]))
    await expect(telegram.getChat(markedId(5))).resolves.toBeNull()
  })

  test('is null when the account has left it', async () => {
    const { respondWith, telegram } = setup()
    respondWith('messages.getChats', () => chatsOf(basicGroup({ left: true })))
    await expect(telegram.getChat(-9)).resolves.toBeNull()
  })

  test('a basic group that got topics is followed to its new id', async () => {
    const { respondWith, telegram } = setup()
    const migratedTo: tl.RawInputChannel = {
      _: 'inputChannel',
      channelId: 5,
      accessHash: Long.fromNumber(77),
    }
    respondWith('messages.getChats', () => chatsOf(basicGroup({ deactivated: true, migratedTo })))
    respondWith('channels.getChannels', ({ id: [input] }) => {
      const isKnown = input?._ === 'inputChannel' && input.accessHash.eq(77)
      if (!isKnown) throw rpcError(400, 'CHANNEL_INVALID')
      return chatsOf(channel())
    })
    respondWith('messages.getDialogs', dialogs([channel()]))
    await expect(telegram.getChat(-9)).resolves.toMatchObject({ id: markedId(5), hasTopics: true })
  })
})

/** A group with topics that the library already knows. */
async function setupForum() {
  const stub = setup()
  stub.respondWith('messages.getDialogs', dialogs([channel()]))
  await stub.telegram.listChats()
  return { ...stub, chatId: markedId(5) }
}

describe('topics', () => {
  const forumTopic = (id: number, changes: Partial<tl.RawForumTopic> = {}): tl.RawForumTopic => ({
    _: 'forumTopic',
    id,
    date: id,
    peer: { _: 'peerChannel', channelId: 5 },
    title: `Гілка ${String(id)}`,
    iconColor: 0,
    topMessage: id + 1000,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    unreadCount: 0,
    unreadMentionsCount: 0,
    unreadReactionsCount: 0,
    unreadPollVotesCount: 0,
    fromId: { _: 'peerUser', userId: 1 },
    notifySettings: { _: 'peerNotifySettings' },
    ...changes,
  })

  const message = (id: number): tl.RawMessage => ({
    _: 'message',
    id,
    peerId: { _: 'peerChannel', channelId: 5 },
    date: id,
    message: '',
  })

  const page = (
    topics: tl.TypeForumTopic[],
    withMessages = topics,
  ): tl.messages.RawForumTopics => ({
    _: 'messages.forumTopics',
    count: 150,
    topics,
    messages: withMessages.flatMap((topic) =>
      topic._ === 'forumTopic' ? [message(topic.topMessage)] : [],
    ),
    chats: [channel()],
    users: [],
    pts: 1,
  })

  test('come page by page, even when the last message of a page is deleted', async () => {
    const { respondWith, telegram, chatId } = await setupForum()
    const all = Array.from({ length: 150 }, (_, index) => forumTopic(150 - index))
    const asked: number[] = []
    respondWith('messages.getForumTopics', ({ offsetTopic, offsetDate, limit }) => {
      asked.push(offsetTopic)
      const rest = offsetTopic === 0 ? all : all.filter((topic) => topic.topMessage < offsetDate)
      const topics = rest.slice(0, limit)
      return page(topics, topics.slice(0, -1))
    })
    const topics = await telegram.listTopics(chatId)
    expect(topics).toHaveLength(150)
    expect(topics[0]).toEqual({
      id: 150,
      lastMessageId: 1150,
      title: 'Гілка 150',
      isClosed: false,
      createdAt: 150_000,
    })
    expect(asked.slice(0, 2)).toEqual([0, 52])
  })

  test('deleted ones are left out, closed ones are marked', async () => {
    const { respondWith, telegram, chatId } = await setupForum()
    respondWith('messages.getForumTopics', () =>
      page([forumTopic(7, { closed: true }), { _: 'forumTopicDeleted', id: 8 }]),
    )
    await expect(telegram.listTopics(chatId)).resolves.toMatchObject([{ id: 7, isClosed: true }])
  })

  test('one is asked about by its id, and a deleted one is not a topic', async () => {
    const { respondWith, telegram, chatId } = await setupForum()
    respondWith('messages.getForumTopicsByID', ({ topics }) =>
      page(topics.map((id) => (id === 7 ? forumTopic(id) : { _: 'forumTopicDeleted', id }))),
    )
    await expect(telegram.getTopic(chatId, 7)).resolves.toEqual({
      id: 7,
      lastMessageId: 1007,
      title: 'Гілка 7',
      isClosed: false,
      createdAt: 7000,
    })
    await expect(telegram.getTopic(chatId, 8)).resolves.toBeNull()
    respondWith('messages.getForumTopicsByID', () => {
      throw rpcError(400, 'TOPIC_ID_INVALID')
    })
    await expect(telegram.getTopic(chatId, 9)).resolves.toBeNull()
  })

  test('shows what came after a message, the oldest first', async () => {
    const { respondWith, telegram, chatId, requests } = await setupForum()
    const document: tl.RawDocument = {
      _: 'document',
      id: Long.ONE,
      accessHash: Long.ONE,
      fileReference: new Uint8Array(),
      date: 1,
      mimeType: 'video/mp4',
      size: 5_000_000_000,
      dcId: 2,
      attributes: [
        { _: 'documentAttributeVideo', w: 1, h: 1, duration: 1 },
        { _: 'documentAttributeFilename', fileName: 'море.mp4' },
      ],
    }
    respondWith('messages.getReplies', () => ({
      _: 'messages.channelMessages',
      pts: 1,
      count: 7,
      messages: [
        { ...message(57), message: 'Дякую', out: false },
        { ...message(56), out: true, media: { _: 'messageMediaPoll' } as tl.RawMessageMediaPoll },
        { ...message(55), out: true, media: { _: 'messageMediaDocument', document } },
        { _: 'messageEmpty', id: 54 },
        { ...message(53), out: true, media: { _: 'messageMediaPhoto' } },
        { ...message(52), out: true, message: '📁 Б' },
        // With few new messages the server fills the page with older ones.
        { ...message(51), out: true, message: 'старе' },
      ],
      topics: [],
      chats: [channel()],
      users: [],
    }))
    await expect(telegram.messagesAfter(chatId, 7, 51)).resolves.toEqual([
      { id: 52, isMine: true, content: { kind: 'text', text: '📁 Б' } },
      { id: 53, isMine: true, content: { kind: 'photo' } },
      { id: 55, isMine: true, content: { kind: 'file', name: 'море.mp4', size: 5_000_000_000 } },
      { id: 56, isMine: true, content: { kind: 'other' } },
      { id: 57, isMine: false, content: { kind: 'text', text: 'Дякую' } },
    ])
    expect(requests.at(-1)).toMatchObject({ msgId: 7, offsetId: 52, addOffset: -100, minId: 51 })
  })

  test('tells a deleted message from one that is there and from one nobody knows', async () => {
    const { respondWith, telegram, chatId, requests } = await setupForum()
    respondWith('channels.getMessages', () => ({
      _: 'messages.channelMessages',
      pts: 1,
      count: 3,
      messages: [
        { ...message(52), out: true, media: { _: 'messageMediaPhoto' } },
        { _: 'messageEmpty', id: 53 },
        {
          _: 'messageService',
          id: 54,
          peerId: { _: 'peerChannel', channelId: 5 },
          date: 1,
          action: { _: 'messageActionPinMessage' },
        },
      ],
      topics: [],
      chats: [channel()],
      users: [],
    }))
    const answer = await telegram.messagesById(chatId, [52, 53, 54, 55])
    expect([...answer]).toEqual([
      [52, { id: 52, isMine: true, content: { kind: 'photo' } }],
      [53, null],
      [54, { id: 54, isMine: false, content: { kind: 'other' } }],
    ])
    expect(requests.at(-1)).toMatchObject({
      channel: { _: 'inputChannel', channelId: 5 },
      id: [52, 53, 54, 55].map((id) => ({ _: 'inputMessageID', id })),
    })
  })

  test('a new one is known by the message that opens it', async () => {
    const { respondWith, telegram, chatId } = await setupForum()
    respondWith('messages.createForumTopic', ({ title }) => ({
      _: 'updates',
      updates: [
        {
          _: 'updateNewChannelMessage',
          message: {
            _: 'messageService',
            id: 77,
            peerId: { _: 'peerChannel', channelId: 5 },
            date: 1234,
            action: { _: 'messageActionTopicCreate', title, iconColor: 0 },
          },
          pts: 1,
          ptsCount: 1,
        },
      ],
      users: [],
      chats: [channel()],
      date: 1234,
      seq: 0,
    }))
    await expect(telegram.createTopic(chatId, 'Їжа')).resolves.toEqual({
      id: 77,
      lastMessageId: 77,
      title: 'Їжа',
      isClosed: false,
      createdAt: 1_234_000,
    })
  })
})

describe('sending', () => {
  /** The server accepts parts of files and answers with the number of the new message. */
  async function setupServer() {
    const stub = await setupForum()
    await stub.server.storage.self.store({
      userId: 1,
      isBot: false,
      isPremium: false,
      usernames: [],
    })
    stub.server.getPoolSize = () => Promise.resolve(2)
    const parts: Buffer[] = []
    const savePart = ({ filePart, bytes }: { filePart: number; bytes: Uint8Array }) => {
      parts[filePart] = Buffer.from(bytes)
      return true as unknown as tl.TlObject
    }
    stub.respondWith('upload.saveFilePart', savePart)
    stub.respondWith('upload.saveBigFilePart', savePart)
    const accept = ({ randomId }: { randomId: Long }): tl.RawUpdates => ({
      _: 'updates',
      updates: [
        { _: 'updateMessageID', id: 501, randomId },
        {
          _: 'updateNewChannelMessage',
          message: {
            _: 'message',
            id: 501,
            peerId: { _: 'peerChannel', channelId: 5 },
            date: 1,
            message: '',
          },
          pts: 1,
          ptsCount: 1,
        },
      ],
      users: [],
      chats: [channel()],
      date: 1,
      seq: 0,
    })
    stub.respondWith('messages.sendMedia', accept)
    stub.respondWith('messages.sendMessage', accept)
    return { ...stub, received: () => Buffer.concat(parts) }
  }

  const bytes = Buffer.from(Array.from({ length: 1_300_000 }, (_, index) => index % 253))
  const NAME = 'Звіт «Їжа й ґанок».pdf'
  const RANDOM_ID = -5_000_000_000_000_000_001n

  test('a document arrives whole, under its own name and stays a file', async () => {
    const { telegram, chatId, requests, received } = await setupServer()
    const progress: number[] = []
    const file = await telegram.upload(bytesContent(NAME, bytes), {
      onProgress: (sent) => progress.push(sent),
    })
    expect(received().equals(bytes)).toBe(true)
    expect(progress.at(-1)).toBe(bytes.length)

    const message = { chatId, topicId: 77, randomId: RANDOM_ID }
    await expect(
      telegram.send({ ...message, content: { kind: 'document', file } }),
    ).resolves.toEqual({ messageId: 501 })
    const request = requests.at(-1) as tl.messages.RawSendMediaRequest
    expect(request).toMatchObject({
      _: 'messages.sendMedia',
      message: '',
      replyTo: { _: 'inputReplyToMessage', replyToMsgId: 77, topMsgId: 77 },
      media: {
        _: 'inputMediaUploadedDocument',
        forceFile: true,
        attributes: [{ _: 'documentAttributeFilename', fileName: NAME }],
      },
    })
    expect(request.randomId.toString()).toBe(String(RANDOM_ID))
  })

  test('a photo goes as a picture and a video with its size and length', async () => {
    const { telegram, chatId, requests } = await setupServer()
    const file = await telegram.upload(bytesContent('море.mp4', bytes))
    const message = { chatId, topicId: 77, randomId: 1n }
    await telegram.send({ ...message, content: { kind: 'photo', file } })
    expect(requests.at(-1)).toMatchObject({ media: { _: 'inputMediaUploadedPhoto' } })
    const info = { width: 1920, height: 1080, duration: 12.5, canStream: true }
    const thumbnail = new Uint8Array([1, 2, 3])
    await telegram.send({ ...message, content: { kind: 'video', file, info, thumbnail } })
    expect(requests.at(-1)).toMatchObject({
      media: {
        _: 'inputMediaUploadedDocument',
        mimeType: 'video/mp4',
        thumb: { _: 'inputFile' },
        nosoundVideo: true,
        attributes: expect.arrayContaining([
          { _: 'documentAttributeFilename', fileName: 'море.mp4' },
          expect.objectContaining({
            _: 'documentAttributeVideo',
            w: 1920,
            h: 1080,
            duration: 12.5,
            supportsStreaming: true,
          }),
        ]) as unknown,
      },
    })
  })

  test('a text is sent as it is, without a link preview', async () => {
    const { telegram, chatId, requests } = await setupServer()
    const content = { kind: 'text' as const, text: '📁 Подорож / *Львів* <b>2020</b> t.me/x' }
    await telegram.send({ chatId, topicId: 77, randomId: 1n, content })
    expect(requests.at(-1)).toMatchObject({
      _: 'messages.sendMessage',
      message: content.text,
      noWebpage: true,
      replyTo: { topMsgId: 77 },
    })
  })

  test('the «General» topic is not named', async () => {
    const { telegram, chatId, requests } = await setupServer()
    await telegram.send({ chatId, topicId: 1, randomId: 1n, content: { kind: 'text', text: 'а' } })
    expect((requests.at(-1) as tl.messages.RawSendMessageRequest).replyTo).toBeUndefined()
  })

  test('a repeat that has already arrived is told apart', async () => {
    const { telegram, chatId, respondWith } = await setupServer()
    respondWith('messages.sendMessage', () => {
      throw rpcError(500, 'RANDOM_ID_DUPLICATE')
    })
    await expect(
      telegram.send({ chatId, topicId: 7, randomId: 1n, content: { kind: 'text', text: 'а' } }),
    ).rejects.toThrow(DuplicateMessageError)
  })

  test('a file that cannot be read keeps its own reason', async () => {
    const { telegram, requests } = await setupServer()
    const content = bytesContent('а.bin', bytes)
    let reads = 0
    const broken = {
      ...content,
      read: (into: Uint8Array) => {
        reads += 1
        return reads > 1 ? Promise.reject(new FileProblemError('changed')) : content.read(into)
      },
    }
    await expect(telegram.upload(broken)).rejects.toThrow(FileProblemError)
    const sent = requests.length
    await new Promise((done) => setTimeout(done, 5))
    expect(requests).toHaveLength(sent)
  })

  test('a cancelled upload stops', async () => {
    const { telegram } = await setupServer()
    const controller = new AbortController()
    await expect(
      telegram.upload(bytesContent('а.bin', bytes), {
        signal: controller.signal,
        onProgress: () => controller.abort(),
      }),
    ).rejects.toThrow('aborted')
  })

  test('a pause of the library is told only to the upload that is running', async () => {
    const { telegram } = await setupServer()
    const waits: number[] = []
    telegram.reportUploadWait(1)
    await telegram.upload(bytesContent('а.bin', bytes), {
      onProgress: () => telegram.reportUploadWait(9),
      onWait: (seconds) => waits.push(seconds),
    })
    telegram.reportUploadWait(2)
    expect(new Set(waits)).toEqual(new Set([9]))
  })
})

describe('without a connection', () => {
  const never = () => new Promise<never>(() => undefined)
  const chatId = markedId(5)

  /** A group that is known, and a server that has stopped answering. */
  async function setupSilence() {
    const stub = setup()
    const { telegram, server, respondWith } = stub
    respondWith('messages.getDialogs', dialogs([channel()]))
    await telegram.listChats()
    respondWith('messages.getDialogs', never)
    respondWith('channels.getChannels', never)
    respondWith('messages.getForumTopics', never)
    respondWith('messages.createForumTopic', never)
    respondWith('messages.sendMessage', never)
    respondWith('upload.saveFilePart', never)
    await server.storage.self.store({ userId: 1, isBot: false, isPremium: false, usernames: [] })
    server.getPoolSize = () => Promise.resolve(1)
    const content = { kind: 'text' as const, text: 'а' }
    const requests: ((signal?: AbortSignal) => Promise<unknown>)[] = [
      (signal) => telegram.listChats({ signal }),
      (signal) => telegram.getChat(chatId, { signal }),
      (signal) => telegram.listTopics(chatId, { signal }),
      (signal) => telegram.createTopic(chatId, 'Фото', { signal }),
      (signal) => telegram.send({ chatId, topicId: 7, randomId: 1n, content }, { signal }),
    ]
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    return {
      telegram,
      requests,
      setState: (state: ConnectionState) => server.onConnectionState.emit(state),
    }
  }

  test('every request can be cancelled', async () => {
    const { requests } = await setupSilence()
    for (const request of requests) {
      const controller = new AbortController()
      const answer = expect(request(controller.signal)).rejects.toThrow('stop')
      await vi.advanceTimersByTimeAsync(1)
      controller.abort(new Error('stop'))
      await answer
    }
  })

  test('requests give up after a while, and at once when it is known to be lost', async () => {
    const { requests, setState } = await setupSilence()
    const answers = Promise.all(
      requests.map((request) => expect(request()).rejects.toThrow(ConnectionLostError)),
    )
    await vi.advanceTimersByTimeAsync(1)
    setState('connecting')
    await vi.advanceTimersByTimeAsync(10_000)
    await answers
    await expect(requests[0]?.()).rejects.toThrow(ConnectionLostError)
  })

  test('a slow answer is not a lost connection', async () => {
    const { requests, setState } = await setupSilence()
    setState('connected')
    const onEnd = vi.fn()
    void requests[0]?.().finally(onEnd)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(onEnd).not.toHaveBeenCalled()
  })

  test('an upload is not given up, only told about it', async () => {
    const { telegram, setState } = await setupSilence()
    setState('offline')
    await vi.advanceTimersByTimeAsync(10_000)
    const seen: boolean[] = []
    const controller = new AbortController()
    const upload = telegram.upload(bytesContent('а.txt', new Uint8Array([1])), {
      signal: controller.signal,
      onConnection: (isLost) => seen.push(isLost),
    })
    const result = expect(upload).rejects.toThrow('stop')
    await vi.advanceTimersByTimeAsync(60_000)
    setState('connected')
    expect(seen).toEqual([true, false])
    controller.abort(new Error('stop'))
    await result
  })
})
