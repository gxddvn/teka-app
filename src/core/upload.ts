import { setTimeout as sleep } from 'node:timers/promises'
import { findObstacle } from './chat-check'
import type { TakeResult } from './done-folder'
import { FileLoader, type FileLoaderDeps, type UploadPhase } from './file-loader'
import { nameParts, partSizes } from './file-parts'
import { FileProblemError, isSameStamp, readStamp } from './local-files'
import { NO_ANSWER, Patience, type PatienceDeps } from './patience'
import { filesOf, plannedTopics } from './plan'
import {
  ConnectionLostError,
  DuplicateMessageError,
  SignedOutError,
  TelegramRefusal,
  type OutgoingContent,
  type Telegram,
  type TelegramTopic,
  type TopicMessage,
  type UploadedFile,
} from './telegram'
import { ChatTopics } from './topic-match'
import { shortenText } from './topic-title'
import type { MessagePart, MessageSlot, PlanChanges, UploadRecord } from './upload-journal'
import { secondsLeft, SpeedMeter } from './upload-speed'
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

/** What stands over the pieces in the topic: whose they are and how to put them together. */
export interface PartsNote {
  text: string
  /**
   * The same note in every language of the app. After a break the owner may have changed it, and
   * the note that has already arrived must not be sent for the second time in another one.
   */
  variants: readonly string[]
}

export interface UploadDeps extends Pick<
  FileLoaderDeps,
  'makePreview' | 'makeThumbnail' | 'cloud'
> {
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
  /** How big the pieces of a file over the limit are. */
  partSize: number
  describeParts: (file: { name: string; size: number; parts: number }) => PartsNote
  /** Called when something is over. Only for the log. */
  onPhase?: (phase: UploadPhase, ms: number) => void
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
const ESTIMATE_EVERY_MS = 1000
/**
 * Refusals of different files in a row mean that the reason is not in the files. Those that had
 * trouble before tell nothing new; otherwise three of them would block all the others forever.
 */
const MAX_REFUSALS_IN_ROW = 3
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

type FileMessage = Extract<PlannedMessage, { kind: 'file' }>

/** Where the messages go. */
interface Place {
  topicId: number
  topic: PlannedTopic
  loader: FileLoader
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
  /** Messages and files are on their way at the same time, and each of them may have to wait. */
  private readonly waits: Record<'message' | 'file', UploadWait | null> = {
    message: null,
    file: null,
  }
  private readonly patience: Patience
  private readonly speed = new SpeedMeter()
  private estimatedAt = -Infinity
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
    this.patience = new Patience(this.patienceFor('message'), signal)
  }

  private patienceFor(what: 'message' | 'file'): PatienceDeps {
    const { telegram, onTrouble } = this.deps
    return {
      ask: (signal) => telegram.getChat(this.job.chatId, { signal }),
      pause: this.pause,
      onWait: (wait) => this.showWait(what, wait),
      onTrouble,
    }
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
    this.waits.message = this.waits.file = null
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
    const loader = this.loaderFor(topic)
    try {
      const known = await this.findKnownTopic(topic)
      // The topic may have been deleted, and then its files are not sent any more.
      messages = unsentMessages(topic, sent)
      if (messages.length === 0) return
      const topicId = await this.openTopic(topic, known)
      const place = { topicId, topic, loader }
      for (const message of messages) {
        await this.passGate()
        await this.uploadMessage(place, message, () => {
          const next = this.nextToLoad(messages, passed + 1)
          if (next) loader.loadAhead(next.file, next.type)
        })
        passed += 1
      }
    } catch (error) {
      await loader.stop()
      if (!(error instanceof TopicLost)) throw error
      for (const message of messages.slice(passed)) {
        if (message.kind === 'file') this.fail(topic, message.file, error.reason)
      }
    }
  }

  private loaderFor(topic: PlannedTopic): FileLoader {
    const { telegram, makePreview, makeThumbnail, cloud, onPhase } = this.deps
    const deps: FileLoaderDeps = {
      ...this.patienceFor('file'),
      telegram,
      makePreview,
      makeThumbnail,
      cloud,
      passGate: () => this.passGate(),
      onBytes: (file, bytes) => this.countBytes(topic, file, bytes),
      onSpeed: (bytes, ms, file) => this.speed.add(bytes, ms, file.size),
      onPhase: (phase, ms) => onPhase?.(phase, ms),
    }
    return new FileLoader(deps, this.signal)
  }

  /**
   * The next file, when it can go to the server before its turn. Only one that nobody has touched
   * yet: the others may need a look into the topic first.
   */
  private nextToLoad(messages: readonly PlannedMessage[], from: number): FileMessage | null {
    let index = from
    while (messages[index]?.kind === 'caption') index += 1
    const next = messages[index]
    if (next?.kind !== 'file' || next.type === 'split') return null
    const { file, type } = next
    // The owner sees the name of the file that waits for iCloud, so that is done in turn.
    if (file.isInCloud || this.record.isCut(file)) return null
    const isNew = (part: MessagePart) => this.record.slotOf(file, part).state.status === 'waiting'
    return isNew('main') && (type !== 'photo' || isNew('preview')) ? next : null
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
    if (left > 0) {
      await this.pause(left, this.signal)
      this.deps.onPhase?.('gap', left)
    }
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

  /** `onLoaded` is called when the file is on the server and only its messages are left. */
  private async uploadMessage(
    place: Place,
    message: PlannedMessage,
    onLoaded: () => void,
  ): Promise<void> {
    const { topicId, topic } = place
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
        await this.uploadFile(place, message, onLoaded).catch((error: unknown) => {
          if (!isUploadLost(error)) throw error
          return this.uploadFile(place, message, onLoaded)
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
        this.job.withoutCaption.push([topic.title, ...message.folder])
      }
    } finally {
      // The upload has stopped in the middle of the file.
      if (message.kind === 'file' && this.onTheWay.has(message.file)) {
        this.countBytes(topic, message.file, 0)
      }
    }
  }

  private async uploadFile(
    place: Place,
    message: FileMessage,
    onLoaded: () => void,
  ): Promise<void> {
    const { file, type } = message
    if (type === 'split' || this.record.isCut(file)) return this.uploadInParts(place, file)
    const { topicId, topic, loader } = place
    const previewSlot = type === 'photo' ? this.record.slotOf(file, 'preview') : null
    const hasPreview =
      previewSlot !== null && (await this.hasArrived(topicId, previewSlot, { kind: 'photo' }))
    // Both files of a photo are on the server before the first message, so the pair stays together.
    const { original, sha256, preview, video } = await loader.load(file, type, !hasPreview)
    onLoaded()

    let isPictureMissing = false
    if (previewSlot && !hasPreview) {
      if (preview === null) this.record.skip(file, 'preview')
      const isSent =
        preview !== null &&
        (await this.trySend(topicId, previewSlot, { kind: 'photo', file: preview }))
      isPictureMissing = !isSent
    }
    // One slot for both forms: if the video did arrive after all, the file will not be a second one.
    const slot = this.record.slotOf(file, 'main')
    const plays =
      video !== null &&
      (await this.trySend(topicId, slot, { kind: 'video', file: original, ...video }, sha256))
    // A video that cannot be played in the chat still arrives as a file.
    if (!plays) await this.send(topicId, slot, { kind: 'document', file: original }, sha256)
    if (isPictureMissing) this.job.withoutPreview.push(pathOf(topic, file))
  }

  /**
   * Every piece is a message of its own, with its own place in the journal. After a break only
   * those that are missing go, and the file counts as sent when all of them are there.
   */
  private async uploadInParts({ topicId, topic, loader }: Place, file: TopicFile): Promise<void> {
    await loader.bringHere(file)
    const { name, size } = file
    const sizes = this.record.cut(file, partSizes(size, this.deps.partSize))
    const note = this.deps.describeParts({ name, size, parts: sizes.length })
    const text = textContent(note.text)
    const variants = note.variants.map(textContent)
    const noteSlot = this.record.pieceSlot(file, 0)
    // The bytes matter more than the note, so they go without it when Telegram does not take it.
    if (!(await this.hasArrived(topicId, noteSlot, text, ...variants))) {
      await this.trySend(topicId, noteSlot, text)
    }
    for (const [index, part] of nameParts(name, sizes).entries()) {
      const slot = this.record.pieceSlot(file, index + 1)
      if (!(await this.hasArrived(topicId, slot, lookOf(part)))) {
        await this.passGate()
        const { original, sha256 } = await loader.loadBytes(file, part)
        await this.send(topicId, slot, { kind: 'document', file: original }, sha256)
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
    const { status, afterId } = slot.state
    const { randomId } = slot.start(this.newest.get(topicId) ?? 0, sha256)
    let mayHaveArrived = false
    try {
      await this.persist(async () => {
        if (mayHaveArrived && (await this.findArrived(topicId, slot, look))) return
        try {
          const message = { chatId, topicId, randomId, content }
          const start = performance.now()
          const { messageId } = await this.deps.telegram.send(message, { signal })
          this.deps.onPhase?.('send', performance.now() - start)
          slot.confirm(messageId)
          this.noteNewest(topicId, messageId)
        } catch (error) {
          if (error instanceof ConnectionLostError) mayHaveArrived = true
          throw error
        }
      })
    } catch (error) {
      if (error instanceof DuplicateMessageError) {
        // The number is as old as an earlier attempt, and the message may have been deleted since.
        const isOld = status === 'sending'
        if (isOld && (await this.persist(() => this.isDeleted(topicId, afterId ?? 0, look)))) {
          slot.refuse()
          return this.send(topicId, slot, content, sha256)
        }
        return this.confirmDuplicate(topicId, slot, look)
      }
      if (!(error instanceof TelegramRefusal)) throw error
      if (error.code !== NO_ANSWER) slot.refuse()
      else if (await this.persist(() => this.findArrived(topicId, slot, look))) return
      throw error
    }
  }

  /**
   * The message is in Telegram; asks about it only when that is not known for sure. Several looks
   * are for a message that an earlier attempt may have sent in another form.
   */
  private async hasArrived(
    topicId: number,
    slot: MessageSlot,
    ...looks: TopicMessage['content'][]
  ): Promise<boolean> {
    const { status } = slot.state
    if (status === 'sending') return this.persist(() => this.findArrived(topicId, slot, ...looks))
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
    ...looks: TopicMessage['content'][]
  ): Promise<boolean> {
    const { signal } = this
    const messages = await this.deps.telegram
      .messagesAfter(this.job.chatId, topicId, slot.state.afterId ?? 0, { signal })
      // Not worse than without this look: the number still protects from a second message.
      .catch(nullIfRefused)
    const found = messages?.find(
      ({ id, isMine, content }) =>
        isMine && looks.some((look) => looksLike(content, look)) && !this.record.isTaken(id),
    )
    if (!found) return false
    slot.confirm(found.id)
    this.noteNewest(topicId, found.id)
    return true
  }

  /**
   * Telegram remembers the number of a message even when somebody has deleted the message itself.
   * Only a file is worth sending again, and only when nothing of its size is there: Telegram may
   * have changed the name.
   */
  private async isDeleted(
    topicId: number,
    afterId: number,
    look: TopicMessage['content'],
  ): Promise<boolean> {
    if (look.kind !== 'file') return false
    const { signal } = this
    const messages = await this.deps.telegram
      .messagesAfter(this.job.chatId, topicId, afterId, { signal })
      .catch(nullIfRefused)
    if (!messages) return false
    return !messages.some(
      ({ id, isMine, content }) =>
        isMine && content.kind === 'file' && content.size === look.size && !this.record.isTaken(id),
    )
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

  private persist<T>(request: () => Promise<T>): Promise<T> {
    return this.patience.persist(request)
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

  private showWait(what: 'message' | 'file', wait: UploadWait | null): void {
    if (wait === this.waits[what]) return
    this.waits[what] = wait
    this.update({ wait: this.waits.message ?? this.waits.file })
  }

  private estimate(): UploadProgress['pace'] {
    const { messageGap = 0, partSize } = this.deps
    const { plan, sent, failed } = this.job
    const { bytesPerSecond } = this.speed
    if (bytesPerSecond === null) return null
    const left = secondsLeft({
      plan,
      isPassed: (file) => sent.has(file) || failed.has(file),
      bytesThere: (file) => this.onTheWay.get(file) ?? 0,
      bytesPerSecond,
      messageGap: messageGap / 1000,
      partSize,
    })
    return { bytesPerSecond, secondsLeft: left }
  }

  private update(changes: Partial<UploadProgress>): void {
    this.progress = { ...this.progress, ...changes }
    const now = performance.now()
    // It looks through the whole plan, and there may be thousands of files.
    if (now - this.estimatedAt >= ESTIMATE_EVERY_MS) {
      this.estimatedAt = now
      this.progress.pace = this.estimate()
    }
    this.deps.onProgress?.(this.progress)
  }
}

/** The server keeps an uploaded file only for a while, and a break may be longer than that. */
function isUploadLost(error: unknown): boolean {
  return error instanceof TelegramRefusal && error.code.startsWith('FILE_PART')
}

function textContent(text: string): Extract<OutgoingContent, { kind: 'text' }> {
  return { kind: 'text', text: shortenText(text, MAX_TEXT_LENGTH) }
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
    pace: null,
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
