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
  TelegramRefusal,
  type CallOptions,
  type ChatKind,
  type FileContent,
  type OutgoingContent,
  type OutgoingMessage,
  type TelegramChat,
  type TelegramTopic,
  type UploadedFile,
  type UploadOptions,
} from '../../core/telegram'
import type { AccountTelegram } from './connection'
import { translated } from './errors'

const TOPICS_PER_PAGE = 100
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

const KINDS: Partial<Record<Chat['chatType'], ChatKind>> = {
  group: 'basic-group',
  supergroup: 'supergroup',
  channel: 'channel',
  // A group where only admins write; for the upload it is the same as a channel.
  gigagroup: 'channel',
}

/** The real Telegram behind the interface that the logic knows. */
export class MtcuteTelegram implements AccountTelegram {
  /** The upload that is running now, to tell it about a pause the server asks for. */
  private onUploadWait: ((seconds: number) => void) | undefined

  constructor(private readonly client: TelegramClient) {}

  async listChats({ signal }: CallOptions = {}): Promise<TelegramChat[]> {
    return translated(async () => {
      const chats = new Map<number, TelegramChat>()
      for await (const { peer } of this.client.iterDialogs({ archived: 'keep' })) {
        signal?.throwIfAborted()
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
    return translated(async () => {
      const peer = await this.client.resolvePeer(chatId)
      const topics = new Map<number, TelegramTopic>()
      let offset = { offsetDate: 0, offsetId: 0, offsetTopic: 0 }
      for (;;) {
        signal?.throwIfAborted()
        const page = await this.client.call({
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

  async createTopic(
    chatId: number,
    title: string,
    { signal }: CallOptions = {},
  ): Promise<TelegramTopic> {
    // A topic is known by the number of the message that opens it.
    const { id, date } = await translated(
      () => this.client.createForumTopic({ chatId, title }),
      signal,
    )
    return { id, title, isClosed: false, createdAt: date.getTime() }
  }

  /** One upload at a time. */
  async upload(
    file: FileContent,
    { signal, onProgress, onWait }: UploadOptions = {},
  ): Promise<UploadedFile> {
    // The library sends several parts at once; when one fails, the others must stop too.
    const stop = new AbortController()
    this.onUploadWait = onWait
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
      ...(signal ? { abortSignal: signal } : {}),
    }
    const { id } = await translated(
      () =>
        content.kind === 'text'
          ? this.client.sendText(chatId, content.text, { ...params, disableWebPreview: true })
          : this.client.sendMedia(chatId, toInputMedia(content), params),
      signal,
    )
    return { messageId: id }
  }

  private async findChat(chatId: number, options: CallOptions): Promise<Chat | null> {
    const ask = () => translated(() => this.client.getChat(chatId), options.signal)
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

function toTopic({ id, title, closed, date }: tl.RawForumTopic): TelegramTopic {
  return { id, title, isClosed: closed ?? false, createdAt: date * 1000 }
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
