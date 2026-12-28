/** Domain types shared by the logic, main and the window. No runtime code and no Node imports. */

import type { TelegramChat, TelegramTopic } from './telegram'

export type FolderProblem = 'not-a-folder' | 'missing' | 'no-access'

export interface OpenFolder {
  path: string
  name: string
}

/** What waits in the root, counted without looking inside. */
export interface FolderContents {
  archives: number
  folders: number
  files: number
}

export type FolderResult =
  | ({ ok: true; contents: FolderContents } & OpenFolder)
  | { ok: false; path: string; problem: FolderProblem }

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
  /** Somebody else owns the group. */
  | 'not-mine'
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
  /** Another program has it open and lets nobody else read it. Only Windows does that. */
  | 'in-use'
  | 'unreadable'
  /** It is only in iCloud, and iCloud has not given it. */
  | 'not-downloaded'

export type UploadIssueReason = FileProblem | 'topic-closed' | 'topic-gone' | 'refused'

/** A file that did not get to Telegram. */
export interface UploadIssue {
  path: string[]
  reason: UploadIssueReason
}

/** What the app waits for. `until` is a time as in `Date.now()`; null when nobody knows it. */
export type UploadWait =
  | { reason: 'flood' | 'no-connection'; until: number | null }
  /** iCloud brings the file whose turn it is. */
  | { reason: 'icloud'; until: null }

/** Files and bytes that are dealt with: sent or found impossible to send. */
export interface Amount {
  files: number
  bytes: number
}

export interface UploadProgress {
  fileCount: number
  size: number
  done: Amount
  /** The same for every topic; the place in the list is the `id` of the topic. */
  topics: Amount[]
  /** What became of every source; null while it is not finished. */
  sources: (SourceOutcome | null)[]
  current: { topicId: number; folder: string[]; name: string } | null
  wait: UploadWait | null
  /** How fast the network takes files and about how long the rest will take; null at the start. */
  pace: { bytesPerSecond: number; secondsLeft: number } | null
}

export type StayReason =
  /** Something in it is not in Telegram. */
  | 'not-all-sent'
  /** It is not the same as it was when the plan was made. */
  | 'changed'
  /** All of it is in Telegram, but another program has something of it open. */
  | 'in-use'
  /** The disk did not let move it. */
  | 'move-failed'

/** Whether the source has left for the folder of finished ones. */
export type SourceOutcome = { moved: true } | { moved: false; reason: StayReason }

/** Why the upload ended before the end of the plan. */
export type UploadStop =
  | ChatObstacle
  | 'chat-gone'
  | 'signed-out'
  | 'refused'
  /** Something that nobody has foreseen. */
  | 'crashed'

/** Every file of the plan is counted as sent or named in `failed` or in `waiting`. */
export interface UploadReport {
  /** Together with the files of earlier attempts. */
  sentFiles: number
  /** How many of them were in Telegram before: another copy of the folder has brought them. */
  recalledFiles: number
  failed: UploadIssue[]
  /** Their turn has not come: the upload was stopped before. */
  waiting: string[][]
  /**
   * Not in Telegram as they are now: the owner has added or changed them since the plan. A new
   * folder or archive in the root is one item here.
   */
  changed: string[][]
  /** Photos that went only as a file, because no small picture could be made. */
  withoutPreview: string[][]
  /** Folders whose caption was refused: their files stand under the caption before. */
  withoutCaption: string[][]
  /** Null when every file of the plan had its turn. */
  stoppedBy: UploadStop | null
}

export type WarningReason =
  /** No permission to read. */
  | 'no-access'
  /** Another program has it open and lets nobody else read it. */
  | 'in-use'
  /** Could not be read for another reason, for example it disappeared during the scan. */
  | 'unreadable'
  /** It is only in iCloud, and the app cannot bring it here. */
  | 'not-downloaded'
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
  /** Unpacks to a size that no honest archive has. */
  | 'zip-suspicious'

export interface ScanWarning {
  /** Names from the root folder down to the item. */
  path: string[]
  reason: WarningReason
}

export interface FileStamp {
  size: number
  modifiedAt: number
}

export interface ScannedFile extends FileStamp {
  /** Names from the root folder down to the file, in composed Unicode. */
  path: string[]
  /** Exact path on disk, for reading. */
  diskPath: string
  /** Only for a file from a ZIP. */
  crc32?: number
  /** Its bytes were not on this Mac when the folder was looked through. */
  isInCloud?: boolean
}

export interface ScanResult {
  /** All files except the ZIP archives of the root, in natural order. */
  files: ScannedFile[]
  /** ZIP archives that lie directly in the root. Deeper ones are ordinary files. */
  archives: ScannedFile[]
  warnings: ScanWarning[]
}

export interface ArchivedFile extends FileStamp {
  /** Names from the top of the archive down to the file, in composed Unicode. */
  path: string[]
  /** Tells apart two files with the same path, which a ZIP may have. */
  crc32: number
}

export interface ArchiveListing {
  /** Empty when the archive as a whole cannot be used; the reason is in the warnings. */
  files: ArchivedFile[]
  /** Paths are relative to the archive; an empty path means the archive itself. */
  warnings: ScanWarning[]
}

/** A ZIP from the root whose files already lie on the disk. */
export interface UnpackedArchive extends FileStamp {
  name: string
  diskPath: string
  /** Paths are relative to the archive. */
  files: ScannedFile[]
}

export interface TopicFile extends FileStamp {
  /** Folders between the topic and the file; empty when the file lies directly in the topic folder. */
  folder: string[]
  name: string
  diskPath: string
  /**
   * Tells the file apart from all others of its source and is the same in every launch. The place
   * in `_temp` is not: an archive may be unpacked to another folder the next time.
   */
  place: string
  /** Only for a file from a ZIP, whose date means nothing: it depends on the time zone. */
  crc32?: number
  /** Its bytes were not on this Mac when the plan was made. */
  isInCloud?: boolean
}

export interface Topic {
  /** What the source calls it; the same in every launch, unlike the title. */
  name: string
  title: string
  files: TopicFile[]
}

/** `loose` stands for the files that lie in the root without a folder. */
export type SourceKind = 'archive' | 'folder' | 'loose'

/** A part of the root that is sent and then leaves the root on its own. */
export interface Source extends FileStamp {
  kind: SourceKind
  name: string
  /** The ZIP or the folder itself; the root for loose files. */
  diskPath: string
  topics: Topic[]
}

/** One step of the upload. The order of steps is the order of messages in the topic. */
export type PlannedMessage =
  | { kind: 'caption'; folder: string[]; text: string }
  | { kind: 'file'; file: TopicFile; type: FileType }

/** `other` goes as a plain document, `split` as several of them: it is over the limit. */
export type FileType = 'photo' | 'video' | 'other' | 'split'

export type SkipReason = 'empty'

export interface SkippedFile {
  topic: string
  file: TopicFile
  reason: SkipReason
}

export interface PlannedTopic {
  /** The place of the topic in the whole plan. */
  id: number
  name: string
  title: string
  messages: PlannedMessage[]
  /** What will be sent; skipped files are not counted. */
  fileCount: number
  size: number
}

export interface PlannedSource extends Omit<Source, 'topics'> {
  topics: PlannedTopic[]
  /** Something in it cannot get to Telegram, so it has to stay where it is. */
  hasGaps: boolean
}

export interface UploadPlan {
  /** In the order in which the topics have to stand in Telegram, from the top down. */
  sources: PlannedSource[]
  skipped: SkippedFile[]
}

export interface TopicSummary {
  id: number
  title: string
  fileCount: number
  size: number
  /** How many of the files are in Telegram already. */
  sentFiles: number
}

export interface SourceSummary {
  kind: SourceKind
  name: string
  topics: TopicSummary[]
  /** It will stay in the root: something in it cannot get to Telegram. */
  hasGaps: boolean
}

/** A file that is too big for one message. */
export interface SplitSummary {
  path: string[]
  size: number
  parts: number
}

export interface SkippedSummary {
  path: string[]
  size: number
  reason: SkipReason
}

/** What the window needs to show a plan: totals and topics, not thousands of files. */
export interface PlanSummary {
  sources: SourceSummary[]
  fileCount: number
  size: number
  /** How many of these files are in Telegram already, and how big they are together. */
  sentFiles: number
  sentSize: number
  /** Files that have changed since an earlier upload has sent them. They go once more. */
  changed: string[][]
  /** What an earlier plan had and what is not on the disk any more, not sent. */
  missing: string[][]
  /** Files that are not on this Mac yet: iCloud brings them one by one while the rest is sent. */
  inCloud: Amount
  /** Files that go in pieces. */
  split: SplitSummary[]
  skipped: SkippedSummary[]
  warnings: ScanWarning[]
  /** Something in the root cannot be sent and stays there, whatever happens to the rest. */
  leavesBehind: boolean
  maxFileSize: number
}

/** Files of one topic, for a look inside. `total` may be more than there are in the list. */
export interface TopicContents {
  files: { folder: string[]; name: string; size: number; isSent: boolean }[]
  total: number
}

/** An upload that was not finished in an earlier launch. */
export interface UnfinishedUpload {
  chatId: number
  /** Null when Telegram had no time to tell it. */
  chatTitle: string | null
  fileCount: number
  sentFiles: number
}

export interface PrepareProgress {
  /**
   * `downloading`: a ZIP comes from iCloud, because its content is needed for the plan.
   * `comparing`: files of a known folder are compared with those that are in Telegram.
   */
  stage: 'scanning' | 'downloading' | 'unpacking' | 'comparing'
  /** The ZIP that is being downloaded or unpacked. */
  archive: string | null
  size: number
  bytesDone: number
}

export type WorkProblem =
  | FolderProblem
  /** The app's own folders cannot be made in the root. */
  | 'read-only'
  /** The app cannot read what it has sent before, and must not guess. */
  | 'no-journal'
  /** The folder may be in Telegram already, and Telegram does not answer. */
  | 'not-compared'
  | 'failed'

/** Where the owner is on the way from a folder to Telegram. */
export type WorkState =
  | { step: 'idle'; problem: WorkProblem | null }
  | { step: 'preparing'; progress: PrepareProgress }
  /**
   * Nothing was unpacked: `need` bytes have to be free, and only `free` are. `cloudSize` of them are
   * for files that are only in iCloud now.
   */
  | { step: 'no-space'; need: number; free: number; cloudSize: number }
  | { step: 'plan'; plan: PlanSummary }
  | { step: 'moving'; sources: SourceSummary[]; progress: UploadProgress; isPaused: boolean }
  | { step: 'finished'; plan: PlanSummary; progress: UploadProgress; report: UploadReport }
