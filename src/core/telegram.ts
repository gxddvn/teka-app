/**
 * What the app needs from Telegram. The logic knows only this file: the library that talks to
 * the server stays in src/main, and tests use the fake from src/testing.
 */

export type ChatKind =
  | 'channel'
  /** An ordinary group: it has no topics until they are switched on in its settings. */
  | 'basic-group'
  | 'supergroup'

export interface TelegramChat {
  id: number
  title: string
  kind: ChatKind
  /** This account owns the chat: it has created it or was made its owner. */
  isMine: boolean
  /** Topics are switched on. */
  hasTopics: boolean
  canManageTopics: boolean
  canSendFiles: boolean
}

export interface TelegramTopic {
  id: number
  title: string
  isClosed: boolean
  /** Milliseconds, as in `Date.now()`. */
  createdAt: number
  /** The newest message at the moment of the answer. Later messages have greater numbers. */
  lastMessageId: number
}

/** The bytes of one file, read from the start to the end. */
export interface FileContent {
  /** The name the file has in Telegram. */
  name: string
  size: number
  /** Fills the buffer and returns how many bytes it got; 0 at the end. */
  read(into: Uint8Array): Promise<number>
}

/** A file that is on the server but not in any chat yet. */
export interface UploadedFile {
  readonly name: string
  readonly size: number
  /** Only the implementation that made it knows what is inside. */
  readonly handle: unknown
}

export interface VideoInfo {
  width: number
  height: number
  /** Seconds. */
  duration: number
  /** The file starts with its index, so it plays before it is fully loaded. */
  canStream: boolean
}

export type OutgoingContent =
  | { kind: 'text'; text: string }
  /** A compressed picture that opens right in the chat. */
  | { kind: 'photo'; file: UploadedFile }
  /** Plays in the chat. `thumbnail` is a small JPEG that is seen before the video is loaded. */
  | { kind: 'video'; file: UploadedFile; info: VideoInfo; thumbnail: Uint8Array | null }
  /** Always stays a file, even when Telegram could show it as a picture or a video. */
  | { kind: 'document'; file: UploadedFile }

export interface OutgoingMessage {
  chatId: number
  topicId: number
  /**
   * A signed 64-bit number chosen by the caller. A repeat with the same number never makes a
   * second message, so the caller can safely try again after a crash or a lost connection.
   */
  randomId: bigint
  content: OutgoingContent
}

/** A message that is already in the topic, for finding out what arrived before a crash. */
export interface TopicMessage {
  id: number
  /** This account has sent it. */
  isMine: boolean
  content:
    | { kind: 'text'; text: string }
    | { kind: 'photo' }
    /** Everything that keeps its bytes: a document, and also a video that plays in the chat. */
    | { kind: 'file'; name: string | null; size: number }
    | { kind: 'other' }
}

export interface CallOptions {
  signal?: AbortSignal | undefined
}

export interface UploadOptions extends CallOptions {
  /** How many bytes of the file are on the server. */
  onProgress?: ((sent: number) => void) | undefined
  /** The server asked to slow down; the upload goes on by itself after so many seconds. */
  onWait?: ((seconds: number) => void) | undefined
  /** The connection was lost or is back; the upload goes on by itself. */
  onConnection?: ((isLost: boolean) => void) | undefined
}

/** Every method may throw the errors listed below. */
export interface Telegram {
  /** Groups and channels of the account, the most recent first. Private chats are left out. */
  listChats(options?: CallOptions): Promise<TelegramChat[]>
  /** Fresh data about one chat; null when the account is not in it any more. */
  getChat(chatId: number, options?: CallOptions): Promise<TelegramChat | null>
  listTopics(chatId: number, options?: CallOptions): Promise<TelegramTopic[]>
  /** Fresh data about one topic; null when it was deleted. */
  getTopic(chatId: number, topicId: number, options?: CallOptions): Promise<TelegramTopic | null>
  createTopic(chatId: number, title: string, options?: CallOptions): Promise<TelegramTopic>
  upload(file: FileContent, options?: UploadOptions): Promise<UploadedFile>
  send(message: OutgoingMessage, options?: CallOptions): Promise<{ messageId: number }>
  /** The messages that came to the topic right after the given one, the oldest first; up to 100. */
  messagesAfter(
    chatId: number,
    topicId: number,
    messageId: number,
    options?: CallOptions,
  ): Promise<TopicMessage[]>
  /**
   * These very messages, up to 100 of them; null stands for one that was deleted. A message about
   * which nothing is known is not in the answer.
   */
  messagesById(
    chatId: number,
    messageIds: readonly number[],
    options?: CallOptions,
  ): Promise<Map<number, TopicMessage | null>>
}

/** Too many requests: nothing was done, repeat after so many seconds. */
export class FloodWaitError extends Error {
  constructor(readonly seconds: number) {
    super(`Telegram asks to wait ${seconds} s`)
    this.name = 'FloodWaitError'
  }
}

/** A message with this `randomId` has already been accepted. */
export class DuplicateMessageError extends Error {
  constructor() {
    super('Telegram already has this message')
    this.name = 'DuplicateMessageError'
  }
}

/** There was no proper answer: the request may or may not have been done. */
export class ConnectionLostError extends Error {
  constructor(options?: ErrorOptions) {
    super('Lost the connection to Telegram', options)
    this.name = 'ConnectionLostError'
  }
}

/** The account is not signed in any more, for example the session was ended on the phone. */
export class SignedOutError extends Error {
  constructor() {
    super('The Telegram session has ended')
    this.name = 'SignedOutError'
  }
}

/** Telegram refused the request, and repeating it will not help. */
export class TelegramRefusal extends Error {
  /** `code` is the name Telegram gives to the error, such as TOPIC_CLOSED. */
  constructor(readonly code: string) {
    super(`Telegram refused: ${code}`)
    this.name = 'TelegramRefusal'
  }
}
