/** Domain types shared by the logic, main and the window. No runtime code and no Node imports. */

import type { TelegramChat, TelegramTopic } from './telegram'

export type FolderProblem = 'not-a-folder' | 'missing' | 'no-access'

export interface OpenFolder {
  path: string
  name: string
}

export type FolderResult =
  ({ ok: true } & OpenFolder) | { ok: false; path: string; problem: FolderProblem }

export type AppKeyProblem =
  | 'bad-id'
  | 'bad-hash'
  /** The Mac cannot encrypt now, so the key was not saved. */
  | 'no-encryption'
  /** There is a saved key, but it cannot be decrypted. */
  | 'unreadable'
  /** Telegram does not know this key. */
  | 'rejected'

export type SignInProblem =
  /** The session was ended from another device or by Telegram. */
  | 'ended'
  /** Too many attempts, Telegram asks to wait. */
  | 'too-many'
  | 'failed'

/** A QR code as an SVG path on a `size` × `size` grid, one unit per module. */
export interface QrCode {
  size: number
  path: string
}

/** What the owner has to do to reach Telegram. Never carries the key itself. */
export type AccountState =
  /** The app key is needed; `problem` tells what is wrong with the last one. */
  | { step: 'key'; problem: AppKeyProblem | null }
  | { step: 'signed-out'; problem: SignInProblem | null }
  /** Waiting for the server: with a saved session, or for the first QR code. */
  | { step: 'connecting'; signingIn: boolean }
  | { step: 'qr'; code: QrCode }
  /** The second password of two-step verification. `checking` is on after it was sent. */
  | { step: 'password'; hint: string | null; wrong: boolean; checking: boolean }
  | { step: 'signed-in'; name: string; isPremium: boolean }

/** Why a request to Telegram did not work, for the owner. */
export type TelegramProblem =
  /** No answer from the server. */
  | 'no-connection'
  | 'signed-out'
  /** Telegram asks to slow down. */
  | 'too-many'
  | 'failed'

export type ChatListResult =
  { ok: true; chats: TelegramChat[] } | { ok: false; problem: TelegramProblem }

/** `chat` is null when nothing is chosen yet. */
export type ChatResult =
  | { ok: true; chat: TelegramChat | null }
  /** `chat-gone`: the account is not in the chosen chat any more. */
  | { ok: false; problem: TelegramProblem | 'chat-gone' }

export type TopicListResult =
  { ok: true; topics: TelegramTopic[] } | { ok: false; problem: TelegramProblem }

/** Why files cannot go to the chosen chat. */
export type ChatObstacle =
  | 'channel'
  | 'basic-group'
  /** A supergroup with topics switched off. */
  | 'topics-off'
  | 'no-topic-rights'
  | 'no-file-rights'

/** Why the bytes of a file cannot be sent. */
export type FileProblem =
  /** The size or the date is not the same as in the plan. */
  | 'changed'
  | 'missing'
  | 'no-access'
  | 'unreadable'
  /** What came out of the ZIP is not what was put there. */
  | 'zip-damaged'
  /** No room on the disk to unpack the file. */
  | 'no-space'

export type UploadIssueReason = FileProblem | 'topic-closed' | 'topic-gone' | 'refused'

/** A file that did not get to Telegram. */
export interface UploadIssue {
  path: string[]
  reason: UploadIssueReason
}

/** What the app waits for. `until` is a time as in `Date.now()`; null when nobody knows it. */
export interface UploadWait {
  reason: 'flood' | 'no-connection'
  until: number | null
}

export interface UploadProgress {
  fileCount: number
  size: number
  /** Files and bytes that are dealt with: sent or found impossible to send. */
  filesDone: number
  bytesDone: number
  current: { topic: string; folder: string[]; name: string } | null
  wait: UploadWait | null
}

/** Why the upload ended before the end of the plan. */
export type UploadStop = ChatObstacle | 'chat-gone' | 'signed-out' | 'refused'

export interface UploadReport {
  sentFiles: number
  failed: UploadIssue[]
  /** Photos that went only as a file, because no small picture could be made. */
  withoutPreview: string[][]
  /** Folders whose caption was refused: their files stand under the caption before. */
  withoutCaption: string[][]
  /** Null when every file of the plan had its turn. */
  stoppedBy: UploadStop | null
}

export type UploadState =
  | { step: 'idle' }
  | { step: 'running'; progress: UploadProgress }
  /** `report` is null when the upload broke down for an unknown reason. */
  | { step: 'finished'; progress: UploadProgress; report: UploadReport | null }

export type WarningReason =
  /** No permission to read. */
  | 'no-access'
  /** Could not be read for another reason, for example it disappeared during the scan. */
  | 'unreadable'
  /** Symbolic links are never followed. */
  | 'link'
  /** A socket, pipe or device. */
  | 'not-a-file'
  /** Not a ZIP inside, cut off, or its list of files is broken. */
  | 'zip-damaged'
  /** Protected with a password. */
  | 'zip-encrypted'
  /** Too big for the Mac archiver that made it: the archive does not say what it really holds. */
  | 'zip-overflow'
  /** The name points outside the archive. */
  | 'zip-unsafe-path'
  /** Packed with a method the app cannot unpack. */
  | 'zip-unsupported'

export interface ScanWarning {
  /** Names from the root folder down to the item. */
  path: string[]
  reason: WarningReason
}

export interface ScannedFile {
  /** Names from the root folder down to the file, in composed Unicode. */
  path: string[]
  /** Exact path on disk, for reading. */
  diskPath: string
  size: number
  modifiedAt: number
}

export interface ScanResult {
  /** All files except the ZIP archives of the root, in natural order. */
  files: ScannedFile[]
  /** ZIP archives that lie directly in the root. Deeper ones are ordinary files. */
  archives: ScannedFile[]
  warnings: ScanWarning[]
}

export interface ArchivedFile {
  /** Names from the top of the archive down to the file, in composed Unicode. */
  path: string[]
  /** Size after unpacking. */
  size: number
  modifiedAt: number
  /** Tells apart two files with the same path, which a ZIP may have. */
  crc32: number
}

export interface ArchiveListing {
  /** Empty when the archive as a whole cannot be used; the reason is in the warnings. */
  files: ArchivedFile[]
  /** Paths are relative to the archive; an empty path means the archive itself. */
  warnings: ScanWarning[]
}

/** Where the bytes of a file are. */
export type FileSource =
  | { kind: 'disk'; diskPath: string }
  /** `path` is the file inside the ZIP, as in `ArchivedFile`. */
  | { kind: 'archive'; archivePath: string; path: string[]; crc32: number }

export interface TopicFile {
  /** Folders between the topic and the file; empty when the file lies directly in the topic folder. */
  folder: string[]
  name: string
  size: number
  modifiedAt: number
  source: FileSource
}

export interface Topic {
  title: string
  files: TopicFile[]
}

/** A ZIP from the root together with the list of its files. */
export interface RootArchive {
  name: string
  diskPath: string
  files: ArchivedFile[]
}

/** One step of the upload. The order of steps is the order of messages in the topic. */
export type PlannedMessage =
  | { kind: 'caption'; folder: string[]; text: string }
  | { kind: 'file'; file: TopicFile; type: FileType }

/** `other` goes as a plain document. */
export type FileType = 'photo' | 'video' | 'other'

export type SkipReason = 'empty' | 'too-big'

export interface SkippedFile {
  topic: string
  file: TopicFile
  reason: SkipReason
}

export interface PlannedTopic {
  title: string
  messages: PlannedMessage[]
  /** What will be sent; skipped files are not counted. */
  fileCount: number
  size: number
  /** How many messages appear in Telegram: a photo makes two, a caption makes one. */
  messageCount: number
}

export interface UploadPlan {
  /** Only topics that get at least one file. */
  topics: PlannedTopic[]
  skipped: SkippedFile[]
}

export interface FolderSummary {
  /** Empty for files that lie directly in the topic folder. */
  path: string[]
  fileCount: number
  size: number
}

export interface TopicSummary {
  title: string
  fileCount: number
  size: number
  folders: FolderSummary[]
}

export interface SkippedSummary {
  path: string[]
  size: number
  reason: SkipReason
}

/** What the window needs to show a plan: totals and folders, not thousands of files. */
export interface PlanSummary {
  topics: TopicSummary[]
  fileCount: number
  size: number
  messageCount: number
  skipped: SkippedSummary[]
  warnings: ScanWarning[]
  maxFileSize: number
}

export type PlanResult =
  { ok: true; plan: PlanSummary } | { ok: false; path: string; problem: FolderProblem }
