import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { bytesContent } from './bytes-content'
import { findObstacle } from './chat-check'
import type { CloudFiles } from './cloud-files'
import type { TakeResult } from './done-folder'
import { nameParts, partSizes, type FilePart } from './file-parts'
import { FileProblemError, isSameStamp, openContent, readStamp } from './local-files'
import { filesOf, plannedTopics } from './plan'
import {
  ConnectionLostError,
  DuplicateMessageError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
  type OutgoingContent,
  type Telegram,
  type TelegramTopic,
  type TopicMessage,
  type UploadedFile,
  type UploadOptions,
} from './telegram'
import { ChatTopics } from './topic-match'
import { shortenText } from './topic-title'
import type { MessageSlot, PlanChanges, UploadRecord } from './upload-journal'
import { readVideoInfo } from './video-info'
import type {
  Amount,
  PlannedMessage,
  PlannedSource,
  PlannedTopic,
  SourceOutcome,
  TopicFile,
  UploadIssue,
  UploadIssueReason,
  UploadPlan,
  UploadProgress,
  UploadReport,
  UploadStop,
  UploadWait,
} from './types'
import { fileType, skipReason, type UploadRules } from './upload-rules'

export interface UploadJob {
  chatId: number
  plan: UploadPlan
  /** Files that are in Telegram already. Grows with every file, so another attempt can go on. */
  sent: Set<TopicFile>
  /** Those of them that another copy of the folder has brought there. */
  recalled: Set<TopicFile>
  /** What the journal has to learn at the start. It takes that only once, so then this is null. */
  changes: PlanChanges | null
  /** What the last attempt could not send, and why. */
  failed: Map<TopicFile, UploadIssue>
  /** What became of every source of the plan. */
  outcomes: (SourceOutcome | null)[]
  /** Files in every source that the owner has added or changed since the plan was made. */
  changed: string[][][]
  /** Files and folders that arrived, but not quite as planned. They are for the report. */
  withoutPreview: string[][]
  withoutCaption: string[][]
}

export function newJob(
  chatId: number,
  plan: UploadPlan,
  sent: Iterable<TopicFile> = [],
  changes: PlanChanges | null = null,
): UploadJob {
  return {
    chatId,
    plan,
    sent: new Set(sent),
    recalled: new Set(changes?.recalled?.keys()),
    changes,
    failed: new Map(),
    outcomes: plan.sources.map(() => null),
    changed: plan.sources.map(() => []),
    withoutPreview: [],
    withoutCaption: [],
  }
}

/** Where every file of the plan is now: sent, failed or still waiting for its turn. */
export function reportOf(job: UploadJob, stoppedBy: UploadStop | null): UploadReport {
  const { plan, sent, recalled, failed, changed, withoutPreview, withoutCaption } = job
  return {
    sentFiles: sent.size,
    recalledFiles: recalled.size,
    failed: [...failed.values()],
    waiting: plannedTopics(plan).flatMap((topic) =>
      filesOf(topic)
        .filter((file) => !sent.has(file) && !failed.has(file))
        .map((file) => pathOf(topic, file)),
    ),
    changed: changed.flat(),
    withoutPreview,
    withoutCaption,
    stoppedBy,
  }
}

function pathOf({ title }: PlannedTopic, { folder, name }: TopicFile): string[] {
  return [title, ...folder, name]
}

/**
 * Looks once more at the files that are not sent yet: the owner may have changed some of them
 * and wants the new ones. Files from a ZIP have to be exactly the ones that are in it.
 */
export async function refreshPlan(
  { plan, sent, outcomes }: Pick<UploadJob, 'plan' | 'sent' | 'outcomes'>,
  rules: UploadRules,
): Promise<UploadPlan> {
  const refreshMessage = async (message: PlannedMessage): Promise<PlannedMessage> => {
    if (message.kind === 'caption' || sent.has(message.file)) return message
    const stamp = await readStamp(message.file.diskPath).catch(() => null)
    if (!stamp || isSameStamp(stamp, message.file)) return message
    // It would be refused anyway, so it stays among the changed ones.
    if (skipReason(stamp.size)) return message
    const file = { ...message.file, ...stamp }
    return { ...message, file, type: fileType(file, rules) }
  }
  const refreshTopic = async (topic: PlannedTopic): Promise<PlannedTopic> => {
    const messages = await Promise.all(topic.messages.map(refreshMessage))
    const size = filesOf({ ...topic, messages }).reduce((sum, file) => sum + file.size, 0)
    return { ...topic, messages, size }
  }

  const sources: PlannedSource[] = []
  for (const [index, source] of plan.sources.entries()) {
    // What has left for `_done` does not get another turn, whatever stands in its place now.
    if (source.kind === 'archive' || outcomes[index]?.moved) {
      sources.push(source)
      continue
    }
    const topics: PlannedTopic[] = []
    for (const topic of source.topics) topics.push(await refreshTopic(topic))
    sources.push({ ...source, topics })
  }
  return { ...plan, sources }
}

export interface UploadDeps {
  telegram: Pick<
    Telegram,
    'getChat' | 'listTopics' | 'getTopic' | 'createTopic' | 'upload' | 'send' | 'messagesAfter'
  >
  /** Called when every file of a source had its turn; moves it away if nothing was left behind. */
  finishSource: (source: PlannedSource, sent: ReadonlySet<TopicFile>) => Promise<TakeResult>
  /** Resolves at once, or when the owner ends the pause. */
  passGate?: (signal: AbortSignal) => Promise<void>
  /** Called before every message. */
  onMessage?: () => void
  /** Called when a request has not got through or was refused. Only for the log. */
  onTrouble?: (error: unknown) => void
  /** Makes a small JPEG of a photo; null when that is not possible. */
  makePreview: (photoPath: string, signal: AbortSignal) => Promise<Uint8Array | null>
  /** Makes a tiny JPEG of a video; null when that is not possible. */
  makeThumbnail: (videoPath: string) => Promise<Uint8Array | null>
  /** Brings files that are only in iCloud. */
  cloud?: Pick<CloudFiles, 'download'> | undefined
  /** How big the pieces of a file over the limit are. */
  partSize: number
  /** What stands over the pieces in the topic: whose they are and how to put them together. */
  describeParts: (file: { name: string; size: number; parts: number }) => string
  /** Called on every change; a copy that the receiver may keep. */
  onProgress?: (progress: UploadProgress) => void
  /**
   * The least time between two messages, in milliseconds. Telegram does not say how many it takes
   * for spam, so the app does not go as fast as it could. Large files take longer than that anyway.
   */
  messageGap?: number
  /** Waits for so many milliseconds; replaced in tests. */
  pause?: (ms: number, signal: AbortSignal) => Promise<void>
}

const MAX_TEXT_LENGTH = 4096
const MAX_RETRY_PAUSE_S = 60
/** After so many failures it is worth asking whether the connection is really the reason. */
const SUSPICIOUS_FAILURES = 6
/** One is not enough: the network may have come back just between the request and the question. */
const FAILURES_WHILE_ONLINE = 3
/**
 * Refusals of different files in a row mean that the reason is not in the files. Those that had
 * trouble before tell nothing new; otherwise three of them would block all the others forever.
 */
const MAX_REFUSALS_IN_ROW = 3
/** Our own code: the server answers other requests, but never this one. It may even have done it. */
const NO_ANSWER = 'NO_ANSWER'

/**
 * Sends everything of the plan that is not in Telegram yet, strictly one message after another.
 * Goes from the last topic to the first one: Telegram shows the topic with the newest message on
 * top, so in the end the topics stand there as in the plan. A problem with one file never stops
 * the rest. Throws only when it is cancelled or something unforeseen happens. `record` has to
 * know every file of the plan: it writes down each message before and after it is sent.
 */
export async function uploadPlan(
  job: UploadJob,
  record: UploadRecord,
  deps: UploadDeps,
  signal: AbortSignal,
): Promise<UploadReport> {
  return new Uploader(job, record, deps, signal).run()
}

/** Ends the whole upload: nothing else can be sent either. */
class Stopped extends Error {
  constructor(readonly reason: UploadStop) {
    super(`The upload was stopped: ${reason}`)
  }
}

/** The rest of the topic cannot be sent. */
class TopicLost extends Error {
  constructor(readonly reason: 'topic-closed' | 'topic-gone' | 'refused') {
    super(`The topic cannot be filled: ${reason}`)
  }
}

class Uploader {
  private stoppedBy: UploadStop | null = null
  private readonly topics: ChatTopics
  private readonly pause: NonNullable<UploadDeps['pause']>
  private progress: UploadProgress
  private refusalsInRow = 0
  private lastMessageAt = -Infinity
  /** Bytes of files that are on their way: they are in the progress, though the file is not. */
  private readonly onTheWay = new Map<TopicFile, number>()
  /** Files that were only in iCloud and are on this Mac now. */
  private readonly brought = new Set<TopicFile>()
  /** The newest message in every topic, as far as it is known. */
  private readonly newest = new Map<number, number>()

  constructor(
    private readonly job: UploadJob,
    private readonly record: UploadRecord,
    private readonly deps: UploadDeps,
    private readonly signal: AbortSignal,
  ) {
    this.topics = new ChatTopics(deps.telegram, job.chatId)
    this.pause = deps.pause ?? ((ms, stop) => sleep(ms, undefined, { signal: stop }))
    this.progress = progressOf(job)
  }

  async run(): Promise<UploadReport> {
    this.forgetFailures()
    this.update({})
    try {
      await this.checkChat()
      for (const [index, source] of [...this.job.plan.sources.entries()].reverse()) {
        await this.uploadSource(index, source)
      }
    } catch (error) {
      if (error instanceof SignedOutError) this.stoppedBy = 'signed-out'
      else if (error instanceof Stopped) this.stoppedBy = error.reason
      else if (error instanceof TelegramRefusal) this.stoppedBy = 'refused'
      else throw error
    }
    this.update({ current: null, wait: null })
    return reportOf(this.job, this.stoppedBy)
  }

  /** Every file gets another chance, except those whose folder has left without them. */
  private forgetFailures(): void {
    const { plan, outcomes, failed } = this.job
    const left = plan.sources.filter((_source, index) => outcomes[index]?.moved)
    const final = new Set(left.flatMap(({ topics }) => topics.flatMap(filesOf)))
    for (const file of failed.keys()) if (!final.has(file)) failed.delete(file)
  }

  /** The group may have changed since the owner chose it. */
  private async checkChat(): Promise<void> {
    const { signal } = this
    const chat = await this.persist(() => this.deps.telegram.getChat(this.job.chatId, { signal }))
    const reason = chat ? findObstacle(chat) : 'chat-gone'
    if (reason) throw new Stopped(reason)
    if (chat) this.record.nameChat(chat.title)
  }

  private async uploadSource(index: number, source: PlannedSource): Promise<void> {
    const { sent, outcomes } = this.job
    if (outcomes[index]?.moved) return
    for (const topic of source.topics.toReversed()) await this.uploadTopic(topic)
    this.update({ current: null })
    const { changed = [], ...outcome } = await this.deps.finishSource(source, sent)
    this.record.finishSource(source, outcome)
    outcomes[index] = outcome
    this.job.changed[index] = changed
    this.update({ sources: [...outcomes] })
  }

  private async uploadTopic(topic: PlannedTopic): Promise<void> {
    const { sent } = this.job
    if (filesOf(topic).length === 0) return
    let messages = unsentMessages(topic, sent)
    let passed = 0
    try {
      const known = await this.findKnownTopic(topic)
      // The topic may have been deleted, and then its files are not sent any more.
      messages = unsentMessages(topic, sent)
      if (messages.length === 0) return
      const topicId = await this.openTopic(topic, known)
      for (const message of messages) {
        await this.passGate()
        await this.uploadMessage(topicId, topic, message)
        passed += 1
      }
    } catch (error) {
      if (!(error instanceof TopicLost)) throw error
      for (const message of messages.slice(passed)) {
        if (message.kind === 'file') this.fail(topic, message.file, error.reason)
      }
    }
  }

  /** The topic that got files of this one before, whatever it is called now. */
  private async findKnownTopic(planned: PlannedTopic): Promise<TelegramTopic | null> {
    const topicId = this.record.topicOf(planned)
    if (topicId === null) return null
    const { chatId, sent } = this.job
    const { signal } = this
    const topic = await this.askAboutTopic(() =>
      this.deps.telegram.getTopic(chatId, topicId, { signal }),
    )
    if (topic) return topic
    const lost = filesOf(planned).filter((file) => sent.has(file))
    this.record.forgetTopic(planned)
    for (const file of lost) {
      sent.delete(file)
      this.job.recalled.delete(file)
    }
    const bytes = lost.reduce((sum, { size }) => sum + size, 0)
    this.update(plus(this.progress, planned.id, { files: -lost.length, bytes: -bytes }))
    return null
  }

  private async passGate(): Promise<void> {
    await this.deps.passGate?.(this.signal)
    this.signal.throwIfAborted()
  }

  /** A new topic is a message too. */
  private async keepPace(): Promise<void> {
    const gap = this.deps.messageGap ?? 0
    // The clock of the Mac may be moved back, and that must not turn into a long silence.
    const left = Math.min(this.lastMessageAt + gap - Date.now(), gap)
    if (left > 0) await this.pause(left, this.signal)
    this.lastMessageAt = Date.now()
  }

  private async openTopic(planned: PlannedTopic, known: TelegramTopic | null): Promise<number> {
    const { signal } = this
    if (known === null) await this.keepPace()
    const topic =
      known ?? (await this.askAboutTopic(() => this.topics.open(planned.title, { signal }))).topic
    if (!topic || topic.isClosed) throw new TopicLost('topic-closed')
    this.record.rememberTopic(planned, topic.id)
    this.noteNewest(topic.id, topic.lastMessageId)
    return topic.id
  }

  private async askAboutTopic<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await this.persist(request)
    } catch (error) {
      if (!(error instanceof TelegramRefusal)) throw error
      await this.checkChat()
      throw new TopicLost('refused')
    }
  }

  private async uploadMessage(
    topicId: number,
    topic: PlannedTopic,
    message: PlannedMessage,
  ): Promise<void> {
    const { title } = topic
    let isNew = true
    try {
      if (message.kind === 'caption') {
        await this.sendCaption(topicId, shortenText(message.text, MAX_TEXT_LENGTH))
        return
      }
      const { file } = message
      this.update({ current: { topicId: topic.id, folder: file.folder, name: file.name } })
      // An earlier attempt may have got through, with only its answer lost.
      const slot = this.record.slotOf(file, 'main')
      isNew = slot.state.status === 'waiting'
      if (!(await this.hasArrived(topicId, slot, lookOf(file)))) {
        await this.uploadFile(topicId, topic, message).catch((error: unknown) => {
          if (!isUploadLost(error)) throw error
          return this.uploadFile(topicId, topic, message)
        })
      }
      this.refusalsInRow = 0
      this.job.sent.add(file)
      this.finishFile(topic, file)
    } catch (error) {
      if (error instanceof TelegramRefusal) await this.explainRefusal(topicId, isNew)
      else if (!(error instanceof FileProblemError)) throw error
      if (message.kind === 'file') {
        const reason = error instanceof FileProblemError ? error.problem : 'refused'
        this.fail(topic, message.file, reason)
      } else {
        this.job.withoutCaption.push([title, ...message.folder])
      }
    } finally {
      // The upload has stopped in the middle of the file.
      if (message.kind === 'file' && this.onTheWay.has(message.file)) {
        this.countBytes(topic, message.file, 0)
      }
    }
  }

  private async uploadFile(
    topicId: number,
    topic: PlannedTopic,
    { file, type }: Extract<PlannedMessage, { kind: 'file' }>,
  ): Promise<void> {
    await this.bringHere(file)
    if (type === 'split' || this.record.isCut(file)) {
      await this.uploadInParts(topicId, topic, file)
    } else if (type === 'photo') {
      const hasPreview = await this.uploadPhoto(topicId, topic, file)
      if (!hasPreview) this.job.withoutPreview.push(pathOf(topic, file))
    } else if (type === 'video') {
      await this.uploadVideo(topicId, topic, file)
    } else {
      const { sha256, ...original } = await this.uploadOriginal(topic, file)
      const content: OutgoingContent = { kind: 'document', file: original }
      await this.send(topicId, this.record.slotOf(file, 'main'), content, sha256)
    }
  }

  /**
   * Has to be done before anything looks into the file: such a read hangs until iCloud answers, and
   * nobody would know what the app is waiting for.
   */
  private async bringHere(file: TopicFile): Promise<void> {
    const { cloud, telegram } = this.deps
    if (!file.isInCloud || !cloud || this.brought.has(file)) return
    const { signal } = this
    const download = async (): Promise<boolean> => {
      await this.passGate()
      this.update({ wait: { reason: 'icloud', until: null } })
      try {
        await cloud.download(file.diskPath, file.size, signal)
        return true
      } catch (error) {
        signal.throwIfAborted()
        // It may simply be gone.
        await readStamp(file.diskPath)
        this.deps.onTrouble?.(error)
        return false
      } finally {
        this.update({ wait: null })
      }
    }
    if (!(await download())) {
      // Without the internet iCloud is not to blame. The other files wait for it in the same way.
      await this.persist(() => telegram.getChat(this.job.chatId, { signal }))
      if (!(await download())) throw new FileProblemError('not-downloaded')
    }
    this.brought.add(file)
  }

  /**
   * Every piece is a message of its own, with its own place in the journal. After a break only
   * those that are missing go, and the file counts as sent when all of them are there.
   */
  private async uploadInParts(
    topicId: number,
    topic: PlannedTopic,
    file: TopicFile,
  ): Promise<void> {
    const { name, size } = file
    const sizes = this.record.cut(file, partSizes(size, this.deps.partSize))
    const note = this.deps.describeParts({ name, size, parts: sizes.length })
    const text = { kind: 'text' as const, text: shortenText(note, MAX_TEXT_LENGTH) }
    const noteSlot = this.record.pieceSlot(file, 0)
    // The bytes matter more than the note, so they go without it when Telegram does not take it.
    if (!(await this.hasArrived(topicId, noteSlot, text))) {
      await this.trySend(topicId, noteSlot, text)
    }
    for (const [index, part] of nameParts(name, sizes).entries()) {
      const slot = this.record.pieceSlot(file, index + 1)
      if (!(await this.hasArrived(topicId, slot, lookOf(part)))) {
        await this.passGate()
        const { sha256, ...uploaded } = await this.uploadOriginal(topic, file, part)
        await this.send(topicId, slot, { kind: 'document', file: uploaded }, sha256)
      }
      this.countBytes(topic, file, part.offset + part.size)
    }
    this.record.joinPieces(file)
  }

  /** Files stand under the last caption of the topic, so the same one is not needed again. */
  private async sendCaption(topicId: number, text: string): Promise<void> {
    const slot = this.record.captionSlot(topicId, text)
    if (await this.hasArrived(topicId, slot, { kind: 'text', text })) return
    await this.send(topicId, slot, { kind: 'text', text })
  }

  /** False when only the original was sent. */
  private async uploadPhoto(
    topicId: number,
    topic: PlannedTopic,
    local: TopicFile,
  ): Promise<boolean> {
    const slot = this.record.slotOf(local, 'preview')
    const hasPreview = await this.hasArrived(topicId, slot, { kind: 'photo' })
    const preview = hasPreview ? null : await this.uploadPreview(local)
    // Both are on the server before the first message, so the pair stays together.
    const { sha256, ...original } = await this.uploadOriginal(topic, local)
    const isSent =
      preview !== null && (await this.trySend(topicId, slot, { kind: 'photo', file: preview }))
    if (preview === null) this.record.skip(local, 'preview')
    const content: OutgoingContent = { kind: 'document', file: original }
    await this.send(topicId, this.record.slotOf(local, 'main'), content, sha256)
    return hasPreview || isSent
  }

  /** A video that cannot be played in the chat still arrives as a file. */
  private async uploadVideo(topicId: number, topic: PlannedTopic, local: TopicFile): Promise<void> {
    // A problem with the file itself will come up when its bytes are read.
    const info = await readVideoInfo(local.diskPath).catch(() => null)
    const thumbnail = info && (await this.deps.makeThumbnail(local.diskPath))
    const { sha256, ...file } = await this.uploadOriginal(topic, local)
    // One slot for both forms: if the video did arrive after all, the file will not be a second one.
    const slot = this.record.slotOf(local, 'main')
    const plays =
      info !== null &&
      (await this.trySend(topicId, slot, { kind: 'video', file, info, thumbnail }, sha256))
    if (!plays) await this.send(topicId, slot, { kind: 'document', file }, sha256)
  }

  private async uploadPreview({ diskPath }: TopicFile): Promise<UploadedFile | null> {
    const { signal } = this
    const picture = await this.deps.makePreview(diskPath, signal)
    if (picture === null) return null
    return this.persist(() =>
      this.deps.telegram.upload(bytesContent('preview.jpg', picture), {
        signal,
        ...this.showWaits(),
      }),
    ).finally(() => this.update({ wait: null }))
  }

  /** During an upload the library waits by itself, and the owner has to see it. */
  private showWaits(): Pick<UploadOptions, 'onWait' | 'onConnection'> {
    return {
      onWait: (seconds) => this.update({ wait: waitFor('flood', seconds) }),
      onConnection: (isLost) =>
        this.update({ wait: isLost ? { reason: 'no-connection', until: null } : null }),
    }
  }

  /** False when Telegram does not accept the file in this form. */
  private async trySend(
    topicId: number,
    slot: MessageSlot,
    content: OutgoingContent,
    sha256?: string,
  ): Promise<boolean> {
    try {
      await this.send(topicId, slot, content, sha256)
      return true
    } catch (error) {
      if (error instanceof TelegramRefusal && !isUploadLost(error)) return false
      throw error
    }
  }

  /** Every attempt reads the file, or its piece, from the start, and hashes what it has read. */
  private uploadOriginal(
    topic: PlannedTopic,
    local: TopicFile,
    part?: FilePart,
  ): Promise<UploadedFile & { sha256: string }> {
    const before = part?.offset ?? 0
    return this.persist(async () => {
      this.countBytes(topic, local, before)
      const content = await openContent(local, part)
      const hash = createHash('sha256')
      const gated = {
        ...content,
        read: async (into: Uint8Array) => {
          await this.passGate()
          const length = await content.read(into)
          hash.update(into.subarray(0, length))
          return length
        },
      }
      try {
        const uploaded = await this.deps.telegram.upload(gated, {
          signal: this.signal,
          onProgress: (sent) => {
            this.countBytes(topic, local, before + sent)
            this.update({ wait: null })
          },
          ...this.showWaits(),
        })
        return { ...uploaded, sha256: hash.digest('hex') }
      } finally {
        await content.close()
      }
    }).finally(() => this.update({ wait: null }))
  }

  /**
   * The intent is on the disk before the message leaves, and the result right after the answer.
   * A crash in between leaves the message «sending», so nobody takes it for a new one. Expects
   * that the caller has already looked for such a message in the topic. `sha256` is the content of
   * the file, so the same one can be recognised in a copy of the folder.
   */
  private async send(
    topicId: number,
    slot: MessageSlot,
    content: OutgoingContent,
    sha256?: string,
  ): Promise<void> {
    const { chatId } = this.job
    const { signal } = this
    const look = content.kind === 'text' ? content : lookOf(content.file, content.kind)
    await this.keepPace()
    this.deps.onMessage?.()
    const { randomId } = slot.start(this.newest.get(topicId) ?? 0, sha256)
    let mayHaveArrived = false
    try {
      await this.persist(async () => {
        if (mayHaveArrived && (await this.findArrived(topicId, slot, look))) return
        try {
          const message = { chatId, topicId, randomId, content }
          const { messageId } = await this.deps.telegram.send(message, { signal })
          slot.confirm(messageId)
          this.noteNewest(topicId, messageId)
        } catch (error) {
          if (error instanceof ConnectionLostError) mayHaveArrived = true
          throw error
        }
      })
    } catch (error) {
      if (error instanceof DuplicateMessageError) return this.confirmDuplicate(topicId, slot, look)
      if (!(error instanceof TelegramRefusal)) throw error
      if (error.code !== NO_ANSWER) slot.refuse()
      else if (await this.persist(() => this.findArrived(topicId, slot, look))) return
      throw error
    }
  }

  /** The message is in Telegram; asks about it only when that is not known for sure. */
  private async hasArrived(
    topicId: number,
    slot: MessageSlot,
    look: TopicMessage['content'],
  ): Promise<boolean> {
    const { status } = slot.state
    if (status === 'sending') return this.persist(() => this.findArrived(topicId, slot, look))
    return status === 'done'
  }

  /**
   * Looks for a message whose answer was lost. The number alone is not enough: nobody promises how
   * long Telegram remembers it. Messages go one by one, so it can only be among those that came
   * after the start, and other files with the same look are known by their ids.
   */
  private async findArrived(
    topicId: number,
    slot: MessageSlot,
    look: TopicMessage['content'],
  ): Promise<boolean> {
    const { signal } = this
    const messages = await this.deps.telegram
      .messagesAfter(this.job.chatId, topicId, slot.state.afterId ?? 0, { signal })
      // Not worse than without this look: the number still protects from a second message.
      .catch(nullIfRefused)
    const found = messages?.find(
      ({ id, isMine, content }) => isMine && looksLike(content, look) && !this.record.isTaken(id),
    )
    if (!found) return false
    slot.confirm(found.id)
    this.noteNewest(topicId, found.id)
    return true
  }

  /** Telegram has the message. Its id is needed too, or the next one could be taken for it. */
  private async confirmDuplicate(
    topicId: number,
    slot: MessageSlot,
    look: TopicMessage['content'],
  ): Promise<void> {
    const { chatId } = this.job
    const { signal } = this
    if (await this.persist(() => this.findArrived(topicId, slot, look))) return
    slot.confirm(null)
    const topic = await this.persist(() =>
      this.deps.telegram.getTopic(chatId, topicId, { signal }).catch(nullIfRefused),
    )
    if (topic) this.noteNewest(topicId, topic.lastMessageId)
  }

  private noteNewest(topicId: number, messageId: number): void {
    this.newest.set(topicId, Math.max(messageId, this.newest.get(topicId) ?? 0))
  }

  /** Repeats a request until it gets an answer: waits when Telegram asks or the network is down. */
  private async persist<T>(request: () => Promise<T>): Promise<T> {
    let whileOnline = 0
    for (let failures = 0; ;) {
      this.signal.throwIfAborted()
      try {
        return await request()
      } catch (error) {
        this.signal.throwIfAborted()
        // A wait is not a trouble: everybody sees it in the progress.
        if (!(error instanceof FloodWaitError)) this.deps.onTrouble?.(error)
        if (error instanceof FloodWaitError) {
          await this.wait('flood', error.seconds)
        } else if (error instanceof ConnectionLostError) {
          failures += 1
          const isSuspicious = failures >= SUSPICIOUS_FAILURES && (await this.isOnline())
          whileOnline = isSuspicious ? whileOnline + 1 : 0
          if (whileOnline === FAILURES_WHILE_ONLINE) throw new TelegramRefusal(NO_ANSWER)
          await this.wait('no-connection', Math.min(2 ** (failures - 1), MAX_RETRY_PAUSE_S))
        } else {
          throw error
        }
      }
    }
  }

  private async wait(reason: TelegramWait, seconds: number): Promise<void> {
    this.update({ wait: waitFor(reason, seconds) })
    await this.pause(seconds * 1000, this.signal)
    this.update({ wait: null })
  }

  private async isOnline(): Promise<boolean> {
    try {
      await this.deps.telegram.getChat(this.job.chatId, { signal: this.signal })
      return true
    } catch (error) {
      if (error instanceof ConnectionLostError || error instanceof FloodWaitError) return false
      throw error
    }
  }

  /** Finds out how much a refusal spoils: this file only, the topic or everything. */
  private async explainRefusal(topicId: number, isNew: boolean): Promise<void> {
    const { signal } = this
    await this.checkChat()
    const topic = await this.persist(() =>
      this.deps.telegram.getTopic(this.job.chatId, topicId, { signal }),
    )
    if (!topic) throw new TopicLost('topic-gone')
    if (topic.isClosed) throw new TopicLost('topic-closed')
    if (isNew) this.refusalsInRow += 1
    if (this.refusalsInRow >= MAX_REFUSALS_IN_ROW) throw new Stopped('refused')
  }

  private fail(topic: PlannedTopic, file: TopicFile, reason: UploadIssueReason): void {
    this.job.failed.set(file, { path: pathOf(topic, file), reason })
    this.record.fail(file)
    this.finishFile(topic, file)
  }

  /** `bytes` is how much of the file is on the server, whatever was said about it before. */
  private countBytes({ id }: PlannedTopic, file: TopicFile, bytes: number): void {
    const before = this.onTheWay.get(file) ?? 0
    this.onTheWay.set(file, bytes)
    if (bytes !== before) this.update(plus(this.progress, id, { files: 0, bytes: bytes - before }))
  }

  private finishFile({ id }: PlannedTopic, file: TopicFile): void {
    const before = this.onTheWay.get(file) ?? 0
    this.onTheWay.delete(file)
    this.update(plus(this.progress, id, { files: 1, bytes: file.size - before }))
  }

  private update(changes: Partial<UploadProgress>): void {
    this.progress = { ...this.progress, ...changes }
    this.deps.onProgress?.(this.progress)
  }
}

/** The server keeps an uploaded file only for a while, and a break may be longer than that. */
function isUploadLost(error: unknown): boolean {
  return error instanceof TelegramRefusal && error.code.startsWith('FILE_PART')
}

function nullIfRefused(error: unknown): null {
  if (error instanceof TelegramRefusal) return null
  throw error
}

/** What the message will look like in the topic. */
function lookOf(
  { name, size }: Pick<UploadedFile, 'name' | 'size'>,
  kind: Exclude<OutgoingContent['kind'], 'text'> = 'document',
): TopicMessage['content'] {
  return kind === 'photo' ? { kind } : { kind: 'file', name, size }
}

function looksLike(content: TopicMessage['content'], look: TopicMessage['content']): boolean {
  if (content.kind === 'text' && look.kind === 'text') {
    return content.text.trim() === look.text.trim()
  }
  if (content.kind === 'file' && look.kind === 'file') {
    if (content.size !== look.size) return false
    return content.name === null || content.name.normalize() === look.name?.normalize()
  }
  return content.kind === 'photo' && look.kind === 'photo'
}

type TelegramWait = Exclude<UploadWait['reason'], 'icloud'>

function waitFor(reason: TelegramWait, seconds: number): UploadWait {
  return { reason, until: Date.now() + seconds * 1000 }
}

/** What is done already, before the work goes on. */
export function progressOf({ plan, sent, outcomes }: UploadJob): UploadProgress {
  const topics = plannedTopics(plan)
  const done = topics.map((topic) => {
    const files = filesOf(topic).filter((file) => sent.has(file))
    return { files: files.length, bytes: files.reduce((sum, { size }) => sum + size, 0) }
  })
  return {
    fileCount: topics.reduce((sum, topic) => sum + topic.fileCount, 0),
    size: topics.reduce((sum, topic) => sum + topic.size, 0),
    done: done.reduce(add, { files: 0, bytes: 0 }),
    topics: done,
    sources: [...outcomes],
    current: null,
    wait: null,
  }
}

type Amounts = Pick<UploadProgress, 'done' | 'topics'>

function plus({ done, topics }: Amounts, topicId: number, amount: Amount): Amounts {
  return {
    done: add(done, amount),
    topics: topics.map((topic, id) => (id === topicId ? add(topic, amount) : topic)),
  }
}

function add(a: Amount, b: Amount): Amount {
  return { files: a.files + b.files, bytes: a.bytes + b.bytes }
}

/** A caption goes again only when a file under it still has to be sent. */
function unsentMessages(
  { messages }: PlannedTopic,
  sent: ReadonlySet<TopicFile>,
): PlannedMessage[] {
  const left: PlannedMessage[] = []
  let caption: PlannedMessage | null = null
  for (const message of messages) {
    if (message.kind === 'caption') {
      caption = message
    } else if (!sent.has(message.file)) {
      if (caption) left.push(caption)
      caption = null
      left.push(message)
    }
  }
  return left
}
