import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  ConnectionLostError,
  DuplicateMessageError,
  TelegramRefusal,
  type CallOptions,
  type FileContent,
  type OutgoingContent,
  type OutgoingMessage,
  type Telegram,
  type TelegramChat,
  type TelegramTopic,
  type TopicMessage,
  type UploadedFile,
  type UploadOptions,
} from '../core/telegram'

export interface FakeMessage {
  id: number
  topicId: number
  randomId: bigint
  /** Another member of the group has sent it. */
  isForeign?: boolean
  kind: OutgoingContent['kind']
  text?: string
  name?: string
  size?: number
  /** Hash of the bytes the server received, to compare with the file on disk. */
  sha256?: string
  /** Only for a video: how big the picture is that is seen before it is loaded. */
  thumbnailSize?: number
}

type Method = keyof Telegram

export interface FakeOptions {
  /** Makes every call take this long, so progress can be seen in the window. */
  latencyMs?: number
  bytesPerSecond?: number
  /** Called after every change on the server, before anybody gets the answer. */
  onChange?: () => void
  /** Takes the same message as often as it comes. */
  forgetsNumbers?: boolean
  /** Does not show what is in a topic. */
  hidesHistory?: boolean
}

/** Everything the server knows, ready for a file. */
export interface FakeState {
  nextId: number
  usedRandomIds: string[]
  chats: {
    chat: TelegramChat
    topics: TelegramTopic[]
    messages: (Omit<FakeMessage, 'randomId'> & { randomId: string })[]
  }[]
}

const PART_SIZE = 512 * 1024
const MAX_TITLE_LENGTH = 128
const MAX_TEXT_LENGTH = 4096
const TOPICS_PER_PAGE = 100
const MESSAGES_PER_PAGE = 100
const GENERAL_TOPIC_ID = 1

interface ChatState {
  chat: TelegramChat
  topics: TelegramTopic[]
  messages: FakeMessage[]
}

/**
 * Telegram in memory. It keeps what was sent and refuses what the real server refuses,
 * so the upload can be tested without the network and without the owner's account.
 */
export class FakeTelegram implements Telegram {
  private readonly chats = new Map<number, ChatState>()
  private readonly usedRandomIds = new Set<bigint>()
  private readonly failures: { method: Method; error: Error; accepted: boolean }[] = []
  private nextId = 100
  private uploadWait: number | null = null
  /** Every call in order, to check what was asked and how many times. */
  readonly calls: Method[] = []

  constructor(private readonly options: FakeOptions = {}) {}

  // --- what a test sets up and looks at ---

  addChat(chat: Partial<TelegramChat> = {}): TelegramChat {
    const full: TelegramChat = {
      id: -this.nextId++,
      title: 'Архів',
      kind: 'supergroup',
      isMine: true,
      hasTopics: true,
      canManageTopics: true,
      canSendFiles: true,
      ...chat,
    }
    const topics: TelegramTopic[] = full.hasTopics
      ? [
          {
            id: GENERAL_TOPIC_ID,
            title: 'General',
            isClosed: false,
            createdAt: 0,
            lastMessageId: 1,
          },
        ]
      : []
    this.chats.set(full.id, { chat: full, topics, messages: [] })
    this.options.onChange?.()
    return full
  }

  updateChat(chatId: number, changes: Partial<TelegramChat>): void {
    const state = this.state(chatId)
    state.chat = { ...state.chat, ...changes }
  }

  /** The account leaves the chat or is removed from it. */
  removeChat(chatId: number): void {
    this.chats.delete(chatId)
  }

  addTopic(chatId: number, topic: Partial<TelegramTopic> = {}): TelegramTopic {
    const id = this.nextId++
    const full: TelegramTopic = {
      id,
      title: 'Фото',
      isClosed: false,
      createdAt: id,
      lastMessageId: id,
      ...topic,
    }
    this.state(chatId).topics.push(full)
    this.options.onChange?.()
    return full
  }

  closeTopic(chatId: number, topicId: number): void {
    const topic = this.state(chatId).topics.find(({ id }) => id === topicId)
    if (topic) topic.isClosed = true
  }

  renameTopic(chatId: number, topicId: number, title: string): void {
    const topic = this.state(chatId).topics.find(({ id }) => id === topicId)
    if (topic) topic.title = title
  }

  /** Somebody deletes the topic with everything in it. */
  deleteTopic(chatId: number, topicId: number): void {
    const state = this.state(chatId)
    state.topics = state.topics.filter(({ id }) => id !== topicId)
    state.messages = state.messages.filter((message) => message.topicId !== topicId)
  }

  /** Somebody deletes one message. */
  deleteMessage(chatId: number, messageId: number): void {
    const state = this.state(chatId)
    state.messages = state.messages.filter(({ id }) => id !== messageId)
  }

  topicsOf(chatId: number): readonly TelegramTopic[] {
    return this.state(chatId).topics
  }

  /** Messages of a topic by its title, in the order they came. */
  messagesIn(chatId: number, title: string): FakeMessage[] {
    const { topics, messages } = this.state(chatId)
    const ids = topics.filter((topic) => topic.title === title).map(({ id }) => id)
    return messages.filter(({ topicId }) => ids.includes(topicId))
  }

  /** Another member writes something into the topic. */
  addForeignMessage(
    chatId: number,
    topicId: number,
    message: Pick<FakeMessage, 'kind' | 'text' | 'name' | 'size'>,
  ): void {
    const { topics, messages } = this.state(chatId)
    const id = this.nextId++
    const topic = topics.find((item) => item.id === topicId)
    if (topic) topic.lastMessageId = id
    messages.push({ id, topicId, randomId: 0n, isForeign: true, ...message })
  }

  /** The server does not keep the numbers of messages forever. */
  forgetRandomIds(): void {
    this.usedRandomIds.clear()
  }

  /** The next call of this method fails and changes nothing on the server. */
  failNext(method: Method, error: Error): void {
    this.failures.push({ method, error, accepted: false })
  }

  /** The server does what the next call asks, but the answer never arrives. */
  loseNextAnswer(method: Method): void {
    this.failures.push({ method, error: new ConnectionLostError(), accepted: true })
  }

  /** The server slows down the next upload, which then goes on by itself. */
  slowDownNextUpload(seconds: number): void {
    this.uploadWait = seconds
  }

  snapshot(): FakeState {
    return {
      nextId: this.nextId,
      usedRandomIds: [...this.usedRandomIds].map(String),
      chats: [...this.chats.values()].map(({ chat, topics, messages }) => ({
        chat,
        topics,
        messages: messages.map((message) => ({ ...message, randomId: String(message.randomId) })),
      })),
    }
  }

  /** Only for a server without chats. */
  restore({ nextId, usedRandomIds, chats }: FakeState): void {
    this.nextId = nextId
    for (const id of usedRandomIds) this.usedRandomIds.add(BigInt(id))
    for (const { chat, topics, messages } of chats) {
      this.chats.set(chat.id, {
        chat,
        topics,
        messages: messages.map((message) => ({ ...message, randomId: BigInt(message.randomId) })),
      })
    }
  }

  // --- Telegram ---

  listChats(options?: CallOptions): Promise<TelegramChat[]> {
    return this.answer('listChats', options, () => [...this.chats.values()].map(({ chat }) => chat))
  }

  getChat(chatId: number, options?: CallOptions): Promise<TelegramChat | null> {
    return this.answer('getChat', options, () => this.chats.get(chatId)?.chat ?? null)
  }

  async listTopics(chatId: number, options?: CallOptions): Promise<TelegramTopic[]> {
    const topics: TelegramTopic[] = []
    for (;;) {
      const page = await this.answer('listTopics', options, () => {
        const { chat, topics: all } = this.state(chatId)
        if (!chat.hasTopics) throw new TelegramRefusal('CHANNEL_FORUM_MISSING')
        // The real list goes from the most recently used topic to the oldest one.
        return all
          .toReversed()
          .slice(topics.length, topics.length + TOPICS_PER_PAGE)
          .map((topic) => ({ ...topic }))
      })
      topics.push(...page)
      if (page.length < TOPICS_PER_PAGE) return topics
    }
  }

  getTopic(chatId: number, topicId: number, options?: CallOptions): Promise<TelegramTopic | null> {
    return this.answer('getTopic', options, () => {
      const topic = this.state(chatId).topics.find(({ id }) => id === topicId)
      return topic ? { ...topic } : null
    })
  }

  createTopic(chatId: number, title: string, options?: CallOptions): Promise<TelegramTopic> {
    return this.answer('createTopic', options, () => {
      const { chat } = this.state(chatId)
      if (!chat.hasTopics) throw new TelegramRefusal('CHANNEL_FORUM_MISSING')
      if (!chat.canManageTopics) throw new TelegramRefusal('CHAT_ADMIN_REQUIRED')
      if (title === '' || title.length > MAX_TITLE_LENGTH) {
        throw new TelegramRefusal('TOPIC_TITLE_INVALID')
      }
      return { ...this.addTopic(chatId, { title }) }
    })
  }

  async upload(
    file: FileContent,
    { signal, onProgress, onWait }: UploadOptions = {},
  ): Promise<UploadedFile> {
    const hash = createHash('sha256')
    const part = new Uint8Array(PART_SIZE)
    let sent = 0
    for (;;) {
      signal?.throwIfAborted()
      const length = await file.read(part)
      if (length === 0) break
      hash.update(part.subarray(0, length))
      sent += length
      const { bytesPerSecond } = this.options
      if (bytesPerSecond) await sleep((length / bytesPerSecond) * 1000, undefined, { signal })
      onProgress?.(sent)
    }
    if (sent !== file.size) throw new TelegramRefusal('FILE_PARTS_INVALID')
    if (this.uploadWait !== null) onWait?.(this.uploadWait)
    this.uploadWait = null
    const uploaded = { name: file.name, size: sent, handle: hash.digest('hex') }
    return this.answer('upload', { signal }, () => uploaded)
  }

  send(message: OutgoingMessage, options?: CallOptions): Promise<{ messageId: number }> {
    return this.answer('send', options, () => {
      const { chat, topics, messages } = this.state(message.chatId)
      const topic = topics.find(({ id }) => id === message.topicId)
      if (!chat.canSendFiles) throw new TelegramRefusal('CHAT_WRITE_FORBIDDEN')
      if (!topic) throw new TelegramRefusal('TOPIC_DELETED')
      if (topic.isClosed) throw new TelegramRefusal('TOPIC_CLOSED')
      if (this.usedRandomIds.has(message.randomId) && !this.options.forgetsNumbers) {
        throw new DuplicateMessageError()
      }
      const { content } = message
      if (content.kind === 'text' && content.text.length > MAX_TEXT_LENGTH) {
        throw new TelegramRefusal('MESSAGE_TOO_LONG')
      }
      this.usedRandomIds.add(message.randomId)
      const id = this.nextId++
      topic.lastMessageId = id
      messages.push({
        id,
        topicId: topic.id,
        randomId: message.randomId,
        kind: content.kind,
        ...(content.kind === 'text'
          ? { text: content.text }
          : {
              name: content.file.name,
              size: content.file.size,
              sha256: String(content.file.handle),
            }),
        ...(content.kind === 'video' ? { thumbnailSize: content.thumbnail?.length ?? 0 } : {}),
      })
      this.options.onChange?.()
      return { messageId: id }
    })
  }

  messagesAfter(
    chatId: number,
    topicId: number,
    messageId: number,
    options?: CallOptions,
  ): Promise<TopicMessage[]> {
    return this.answer('messagesAfter', options, () => {
      if (this.options.hidesHistory) throw new TelegramRefusal('CHAT_ADMIN_REQUIRED')
      return this.state(chatId)
        .messages.filter((message) => message.topicId === topicId && message.id > messageId)
        .slice(0, MESSAGES_PER_PAGE)
        .map(toTopicMessage)
    })
  }

  messagesById(
    chatId: number,
    messageIds: readonly number[],
    options?: CallOptions,
  ): Promise<Map<number, TopicMessage | null>> {
    return this.answer('messagesById', options, () => {
      if (this.options.hidesHistory) throw new TelegramRefusal('CHAT_ADMIN_REQUIRED')
      if (messageIds.length > MESSAGES_PER_PAGE) throw new TelegramRefusal('LIMIT_INVALID')
      const { messages } = this.state(chatId)
      const found = new Map(messages.map((message) => [message.id, toTopicMessage(message)]))
      return new Map(messageIds.map((id) => [id, found.get(id) ?? null]))
    })
  }

  private async answer<T>(
    method: Method,
    options: CallOptions | undefined,
    act: () => T,
  ): Promise<T> {
    this.calls.push(method)
    options?.signal?.throwIfAborted()
    if (this.options.latencyMs) {
      await sleep(this.options.latencyMs, undefined, { signal: options?.signal })
    }
    const index = this.failures.findIndex((failure) => failure.method === method)
    const [failure] = index === -1 ? [] : this.failures.splice(index, 1)
    if (failure && !failure.accepted) throw failure.error
    const result = act()
    if (failure) throw failure.error
    return result
  }

  private state(chatId: number): ChatState {
    const state = this.chats.get(chatId)
    if (!state) throw new TelegramRefusal('CHANNEL_PRIVATE')
    return state
  }
}

function toTopicMessage({ id, isForeign, kind, text, name, size }: FakeMessage): TopicMessage {
  const isMine = !isForeign
  if (kind === 'text') return { id, isMine, content: { kind, text: text ?? '' } }
  if (kind === 'photo') return { id, isMine, content: { kind } }
  return { id, isMine, content: { kind: 'file', name: name ?? null, size: size ?? 0 } }
}
