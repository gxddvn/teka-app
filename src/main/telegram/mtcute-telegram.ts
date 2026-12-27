import { extname } from 'node:path'
import {
  InputMedia,
  Long,
  MtPeerNotFoundError,
  type Chat,
  type InputMediaLike,
  type TelegramClient,
  type tl,
  type UploadedFile as LibraryFile,
} from '@mtcute/node'
import {
  ConnectionLostError,
  TelegramRefusal,
  type CallOptions,
  type ChatKind,
  type FileContent,
  type OutgoingContent,
  type OutgoingMessage,
  type Telegram,
  type TelegramChat,
  type TelegramTopic,
  type TopicMessage,
  type UploadedFile,
  type UploadOptions,
} from '../../core/telegram'
import { ConnectionWatch } from './connection-watch'
import { translated } from './errors'

const TOPICS_PER_PAGE = 100
const MESSAGES_PER_PAGE = 100
const GENERAL_TOPIC_ID = 1

/** The library guesses the type by the first bytes, and old MOV files have no sign there. */
const VIDEO_TYPES: Partial<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
}

/** Refusals that mean: this account cannot see the chat. */
const NO_CHAT = new Set([
  'CHANNEL_INVALID',
  'CHANNEL_PRIVATE',
  'CHAT_ID_INVALID',
  'PEER_ID_INVALID',
])

/** Refusals that mean: there is no such topic in the chat. */
const NO_TOPIC = new Set(['MSG_ID_INVALID', 'TOPIC_DELETED', 'TOPIC_ID_INVALID'])

const KINDS: Partial<Record<Chat['chatType'], ChatKind>> = {
  group: 'basic-group',
  supergroup: 'supergroup',
  channel: 'channel',
  // A group where only admins write; for the upload it is the same as a channel.
  gigagroup: 'channel',
}

/** The real Telegram behind the interface that the logic knows. */
export class MtcuteTelegram implements Telegram {
  /** The upload that is running now, to tell it about a pause the server asks for. */
  private onUploadWait: ((seconds: number) => void) | undefined

  private readonly connection: ConnectionWatch

  constructor(private readonly client: TelegramClient) {
    this.connection = new ConnectionWatch(client)
  }

  async listChats({ signal }: CallOptions = {}): Promise<TelegramChat[]> {
    return this.ask(async (client) => {
      const chats = new Map<number, TelegramChat>()
      for await (const { peer } of client.iterDialogs({ archived: 'keep' })) {
        const chat = peer.type === 'chat' ? toChat(peer) : null
        if (chat) chats.set(chat.id, chat)
      }
      return [...chats.values()]
    }, signal)
  }

  async getChat(chatId: number, options: CallOptions = {}): Promise<TelegramChat | null> {
    const chat = await this.findChat(chatId, options)
    // A basic group that got topics became another chat with another id.
    const movedTo = chat?.migratedToId ?? null
    const current = movedTo === null ? chat : await this.findChat(movedTo, options)
    return current && toChat(current)
  }

  /**
   * Asks for the pages itself: the paging of the library stops with an error when the last
   * message of a topic has been deleted.
   */
  async listTopics(chatId: number, { signal }: CallOptions = {}): Promise<TelegramTopic[]> {
    return this.ask(async (client) => {
      const peer = await client.resolvePeer(chatId)
      const topics = new Map<number, TelegramTopic>()
      let offset = { offsetDate: 0, offsetId: 0, offsetTopic: 0 }
      for (;;) {
        const page = await client.call({
          _: 'messages.getForumTopics',
          peer,
          ...offset,
          limit: TOPICS_PER_PAGE,
        })
        const known = topics.size
        for (const topic of page.topics) {
          if (topic._ === 'forumTopic') topics.set(topic.id, toTopic(topic))
        }
        const next = findNextPage(page)
        // Pinned topics may come twice, so only a page without anything new is the end.
        if (!next || topics.size === known) return [...topics.values()]
        offset = next
      }
    }, signal)
  }

  async getTopic(
    chatId: number,
    topicId: number,
    { signal }: CallOptions = {},
  ): Promise<TelegramTopic | null> {
    try {
      const { topics } = await this.ask(
        async (client) =>
          client.call({
            _: 'messages.getForumTopicsByID',
            peer: await client.resolvePeer(chatId),
            topics: [topicId],
          }),
        signal,
      )
      // A deleted topic comes back too, but as another type.
      const topic = topics.find(({ _, id }) => _ === 'forumTopic' && id === topicId)
      return topic?._ === 'forumTopic' ? toTopic(topic) : null
    } catch (error) {
      if (error instanceof TelegramRefusal && NO_TOPIC.has(error.code)) return null
      throw error
    }
  }

  async createTopic(
    chatId: number,
    title: string,
    { signal }: CallOptions = {},
  ): Promise<TelegramTopic> {
    // A topic is known by the number of the message that opens it.
    const { id, date } = await this.ask(
      (client) => client.createForumTopic({ chatId, title }),
      signal,
    )
    return { id, title, isClosed: false, createdAt: date.getTime(), lastMessageId: id }
  }

  /** One upload at a time. */
  async upload(
    file: FileContent,
    { signal, onProgress, onWait, onConnection }: UploadOptions = {},
  ): Promise<UploadedFile> {
    // The library sends several parts at once; when one fails, the others must stop too.
    const stop = new AbortController()
    this.onUploadWait = onWait
    // Parts that are already there stay there, so the file goes on when the network is back.
    const unsubscribe = this.connection.subscribe((isLost) => onConnection?.(isLost))
    if (this.connection.isLost) onConnection?.(true)
    const mime = VIDEO_TYPES[extname(file.name).toLowerCase()]
    try {
      const handle = await translated(
        () =>
          this.client.uploadFile({
            file,
            fileName: file.name,
            fileSize: file.size,
            ...(mime ? { fileMime: mime } : {}),
            abortSignal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal,
            ...(onProgress ? { progressCallback: onProgress } : {}),
          }),
        signal,
      )
      return { name: file.name, size: file.size, handle }
    } finally {
      stop.abort()
      unsubscribe()
      this.onUploadWait = undefined
    }
  }

  /** The library waits by itself while it sends the parts of a file, and calls this before. */
  reportUploadWait(seconds: number): void {
    this.onUploadWait?.(seconds)
  }

  async send(
    { chatId, topicId, randomId, content }: OutgoingMessage,
    { signal }: CallOptions = {},
  ): Promise<{ messageId: number }> {
    const params = {
      randomId: Long.fromBigInt(randomId),
      // Messages of the «General» topic must not name it.
      ...(topicId === GENERAL_TOPIC_ID ? {} : { threadId: topicId }),
    }
    const { id } = await this.ask(
      (client, abortSignal) =>
        content.kind === 'text'
          ? client.sendText(chatId, content.text, {
              ...params,
              abortSignal,
              disableWebPreview: true,
            })
          : client.sendMedia(chatId, toInputMedia(content), { ...params, abortSignal }),
      signal,
    )
    return { messageId: id }
  }

  async messagesAfter(
    chatId: number,
    topicId: number,
    messageId: number,
    { signal }: CallOptions = {},
  ): Promise<TopicMessage[]> {
    const page = await this.ask(
      async (client) =>
        client.call({
          _: 'messages.getReplies',
          peer: await client.resolvePeer(chatId),
          msgId: topicId,
          // A page usually goes back from the offset; a negative step turns it forward.
          offsetId: messageId + 1,
          offsetDate: 0,
          addOffset: -MESSAGES_PER_PAGE,
          limit: MESSAGES_PER_PAGE,
          maxId: 0,
          minId: messageId,
          hash: Long.ZERO,
        }),
      signal,
    )
    if (page._ === 'messages.messagesNotModified') return []
    return page.messages
      .flatMap((message) => (message._ === 'message' ? [toTopicMessage(message)] : []))
      .filter(({ id }) => id > messageId)
      .sort((a, b) => a.id - b.id)
  }

  async messagesById(
    chatId: number,
    messageIds: readonly number[],
    { signal }: CallOptions = {},
  ): Promise<Map<number, TopicMessage | null>> {
    const page = await this.ask(
      async (client) =>
        client.call({
          _: 'channels.getMessages',
          channel: await client.resolveChannel(chatId),
          id: messageIds.map((id) => ({ _: 'inputMessageID', id })),
        }),
      signal,
    )
    if (page._ === 'messages.messagesNotModified') return new Map()
    return new Map(
      page.messages.map((message) => {
        if (message._ === 'messageEmpty') return [message.id, null]
        if (message._ === 'message') return [message.id, toTopicMessage(message)]
        return [message.id, { id: message.id, isMine: false, content: { kind: 'other' } }]
      }),
    )
  }

  /**
   * Runs a request that ends at once when it is cancelled or the connection is lost. Methods with
   * a signal of their own need it once more: without it they erase the shared one.
   */
  private async ask<T>(
    request: (client: TelegramClient, abortSignal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    signal?.throwIfAborted()
    if (this.connection.isLost) throw new ConnectionLostError()
    const lost = new AbortController()
    const unsubscribe = this.connection.subscribe(() => lost.abort(new ConnectionLostError()))
    const abortSignal = signal ? AbortSignal.any([signal, lost.signal]) : lost.signal
    try {
      return await translated(
        () => request(this.client.withParams({ abortSignal }), abortSignal),
        signal,
      )
    } finally {
      unsubscribe()
    }
  }

  private async findChat(chatId: number, options: CallOptions): Promise<Chat | null> {
    const ask = () => this.ask((client) => client.getChat(chatId), options.signal)
    try {
      return await ask().catch(async (error: unknown) => {
        if (!isUnknownPeer(error)) throw error
        // After a launch the library knows no chats; the list teaches it how to reach them.
        await this.listChats(options)
        return ask()
      })
    } catch (error) {
      if (isUnknownPeer(error)) return null
      if (error instanceof TelegramRefusal && NO_CHAT.has(error.code)) return null
      throw error
    }
  }
}

function toInputMedia(content: Exclude<OutgoingContent, { kind: 'text' }>): InputMediaLike {
  const { name, handle } = content.file
  const file = handle as LibraryFile
  if (content.kind === 'photo') return InputMedia.photo(file)
  if (content.kind === 'document') return InputMedia.document(file, { fileName: name })
  const { info, thumbnail } = content
  return InputMedia.video(file, {
    fileName: name,
    width: info.width,
    height: info.height,
    duration: info.duration,
    supportsStreaming: info.canStream,
    ...(thumbnail ? { thumb: thumbnail } : {}),
  })
}

function toTopic({ id, title, closed, date, topMessage }: tl.RawForumTopic): TelegramTopic {
  return {
    id,
    title,
    isClosed: closed ?? false,
    createdAt: date * 1000,
    lastMessageId: topMessage,
  }
}

function toTopicMessage({ id, out, message, media }: tl.RawMessage): TopicMessage {
  return { id, isMine: out ?? false, content: toContent(message, media) }
}

function toContent(text: string, media: tl.TypeMessageMedia | undefined): TopicMessage['content'] {
  if (!media || media._ === 'messageMediaWebPage') return { kind: 'text', text }
  if (media._ === 'messageMediaPhoto') return { kind: 'photo' }
  if (media._ !== 'messageMediaDocument' || media.document?._ !== 'document') {
    return { kind: 'other' }
  }
  const { size, attributes } = media.document
  const name = attributes.find((attribute) => attribute._ === 'documentAttributeFilename')
  return { kind: 'file', name: name?.fileName ?? null, size }
}

/** Topics go from the latest message to the oldest one; the next page starts after the last. */
function findNextPage({ topics, messages, orderByCreateDate }: tl.messages.RawForumTopics) {
  const dates = new Map(
    messages.flatMap((message) =>
      message._ === 'messageEmpty' ? [] : [[message.id, message.date] as const],
    ),
  )
  for (const topic of topics.toReversed()) {
    if (topic._ !== 'forumTopic') continue
    const offsetDate = orderByCreateDate ? topic.date : dates.get(topic.topMessage)
    if (offsetDate === undefined) continue
    return { offsetDate, offsetId: topic.topMessage, offsetTopic: topic.id }
  }
  return null
}

function isUnknownPeer(error: unknown): boolean {
  return error instanceof MtPeerNotFoundError
}

/** Null for a chat that cannot be a destination: one the account has left, or a special kind. */
function toChat(chat: Chat): TelegramChat | null {
  const kind = KINDS[chat.chatType]
  if (!kind || !chat.isMember || chat.isLikelyUnavailable) return null
  const { isCreator, adminRights, permissions, defaultPermissions } = chat
  // Restrictions are personal ones and ones for everybody; admins are free from both.
  const limits = [permissions, defaultPermissions].filter((limit) => limit !== null)
  const isAdmin = isCreator || adminRights !== null
  return {
    id: chat.id,
    title: chat.title,
    kind,
    isMine: isCreator,
    hasTopics: chat.isForum,
    canManageTopics:
      isCreator ||
      (adminRights?.manageTopics ?? false) ||
      (!isAdmin && limits.every((limit) => limit.canManageTopics)),
    canSendFiles:
      isAdmin ||
      limits.every(
        (limit) =>
          limit.canSendText && limit.canSendFiles && limit.canSendPhotos && limit.canSendVideos,
      ),
  }
}
