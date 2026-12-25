import { setTimeout as sleep } from 'node:timers/promises'
import { bytesContent } from './bytes-content'
import { findObstacle } from './chat-check'
import { FileProblemError, openContent, type LocalFile, type LocalFiles } from './local-files'
import {
  ConnectionLostError,
  DuplicateMessageError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
  type OutgoingContent,
  type Telegram,
  type UploadedFile,
  type UploadOptions,
} from './telegram'
import { ChatTopics } from './topic-match'
import { shortenText } from './topic-title'
import { readVideoInfo } from './video-info'
import type {
  PlannedMessage,
  PlannedTopic,
  TopicFile,
  UploadIssueReason,
  UploadPlan,
  UploadProgress,
  UploadReport,
  UploadStop,
  UploadWait,
} from './types'

export interface UploadJob {
  chatId: number
  plan: UploadPlan
}

/** A photo makes two messages, everything else only the main one. */
export type MessagePart = 'preview' | 'main'

export interface UploadDeps {
  telegram: Pick<Telegram, 'getChat' | 'listTopics' | 'createTopic' | 'upload' | 'send'>
  files: LocalFiles
  /**
   * The number that protects a message from being sent twice; asked once for every message. It
   * comes from outside, so later it can be kept on the disk and survive a restart.
   */
  randomIdFor: (message: PlannedMessage, part: MessagePart) => bigint
  /** Makes a small JPEG of a photo; null when that is not possible. */
  makePreview: (photoPath: string, signal: AbortSignal) => Promise<Uint8Array | null>
  /** Makes a tiny JPEG of a video; null when that is not possible. */
  makeThumbnail: (videoPath: string) => Promise<Uint8Array | null>
  /** Called on every change; a copy that the receiver may keep. */
  onProgress?: (progress: UploadProgress) => void
  /** Waits for so many milliseconds; replaced in tests. */
  pause?: (ms: number, signal: AbortSignal) => Promise<void>
}

const MAX_TEXT_LENGTH = 4096
const MAX_RETRY_PAUSE_S = 60
/** After so many failures it is worth asking whether the connection is really the reason. */
const SUSPICIOUS_FAILURES = 8
/** Refusals of different files in a row mean that the reason is not in the files. */
const MAX_REFUSALS_IN_ROW = 3

/**
 * Sends the whole plan, strictly one message after another. A problem with one file never stops
 * the rest. Throws only when it is cancelled or something unforeseen happens.
 */
export async function uploadPlan(
  job: UploadJob,
  deps: UploadDeps,
  signal: AbortSignal,
): Promise<UploadReport> {
  return new Uploader(job, deps, signal).run()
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
  private readonly report: UploadReport = {
    sentFiles: 0,
    failed: [],
    withoutPreview: [],
    withoutCaption: [],
    stoppedBy: null,
  }
  private readonly topics: ChatTopics
  private readonly pause: NonNullable<UploadDeps['pause']>
  private progress: UploadProgress
  private refusalsInRow = 0

  constructor(
    private readonly job: UploadJob,
    private readonly deps: UploadDeps,
    private readonly signal: AbortSignal,
  ) {
    this.topics = new ChatTopics(deps.telegram, job.chatId)
    this.pause = deps.pause ?? ((ms, stop) => sleep(ms, undefined, { signal: stop }))
    const { topics } = job.plan
    this.progress = {
      fileCount: topics.reduce((sum, topic) => sum + topic.fileCount, 0),
      size: topics.reduce((sum, topic) => sum + topic.size, 0),
      filesDone: 0,
      bytesDone: 0,
      current: null,
      wait: null,
    }
  }

  async run(): Promise<UploadReport> {
    this.update({})
    try {
      await this.checkChat()
      for (const topic of this.job.plan.topics) await this.uploadTopic(topic)
    } catch (error) {
      if (error instanceof SignedOutError) this.report.stoppedBy = 'signed-out'
      else if (error instanceof Stopped) this.report.stoppedBy = error.reason
      else if (error instanceof TelegramRefusal) this.report.stoppedBy = 'refused'
      else throw error
    }
    this.update({ current: null, wait: null })
    return this.report
  }

  /** The group may have changed since the owner chose it. */
  private async checkChat(): Promise<void> {
    const { signal } = this
    const chat = await this.persist(() => this.deps.telegram.getChat(this.job.chatId, { signal }))
    const reason = chat ? findObstacle(chat) : 'chat-gone'
    if (reason) throw new Stopped(reason)
  }

  private async uploadTopic({ title, messages }: PlannedTopic): Promise<void> {
    let sent = 0
    try {
      const topicId = await this.openTopic(title)
      for (const message of messages) {
        await this.uploadMessage(topicId, title, message)
        sent += 1
      }
    } catch (error) {
      if (!(error instanceof TopicLost)) throw error
      for (const message of messages.slice(sent)) {
        if (message.kind === 'file') this.fail(title, message.file, error.reason)
      }
    }
  }

  private async openTopic(title: string): Promise<number> {
    const { signal } = this
    try {
      const { state, topic } = await this.persist(() => this.topics.open(title, { signal }))
      if (state === 'closed' || !topic) throw new TopicLost('topic-closed')
      return topic.id
    } catch (error) {
      if (!(error instanceof TelegramRefusal)) throw error
      await this.checkChat()
      throw new TopicLost('refused')
    }
  }

  private async uploadMessage(
    topicId: number,
    title: string,
    message: PlannedMessage,
  ): Promise<void> {
    try {
      if (message.kind === 'caption') {
        const text = shortenText(message.text, MAX_TEXT_LENGTH)
        await this.send(topicId, this.deps.randomIdFor(message, 'main'), { kind: 'text', text })
        return
      }
      const { file } = message
      this.update({ current: { topic: title, folder: file.folder, name: file.name } })
      await this.deps.files.use(
        file,
        async (local) => {
          if (message.type === 'photo') {
            const hasPreview = await this.uploadPhoto(topicId, message, local)
            if (!hasPreview) this.report.withoutPreview.push([title, ...file.folder, file.name])
          } else if (message.type === 'video') {
            await this.uploadVideo(topicId, message, local)
          } else {
            const original = await this.uploadOriginal(local)
            const randomId = this.deps.randomIdFor(message, 'main')
            await this.send(topicId, randomId, { kind: 'document', file: original })
          }
        },
        this.signal,
      )
      this.refusalsInRow = 0
      this.report.sentFiles += 1
      this.finishFile(file)
    } catch (error) {
      if (error instanceof TelegramRefusal) await this.explainRefusal(topicId)
      else if (!(error instanceof FileProblemError)) throw error
      if (message.kind === 'file') {
        this.fail(
          title,
          message.file,
          error instanceof FileProblemError ? error.problem : 'refused',
        )
      } else {
        this.report.withoutCaption.push([title, ...message.folder])
      }
    }
  }

  /** False when only the original was sent. */
  private async uploadPhoto(
    topicId: number,
    message: PlannedMessage,
    local: LocalFile,
  ): Promise<boolean> {
    const preview = await this.uploadPreview(local)
    // Both are on the server before the first message, so the pair stays together.
    const original = await this.uploadOriginal(local)
    const hasPreview =
      preview !== null &&
      (await this.trySend(topicId, this.deps.randomIdFor(message, 'preview'), {
        kind: 'photo',
        file: preview,
      }))
    const randomId = this.deps.randomIdFor(message, 'main')
    await this.send(topicId, randomId, { kind: 'document', file: original })
    return hasPreview
  }

  /** A video that cannot be played in the chat still arrives as a file. */
  private async uploadVideo(
    topicId: number,
    message: PlannedMessage,
    local: LocalFile,
  ): Promise<void> {
    // A problem with the file itself will come up when its bytes are read.
    const info = await readVideoInfo(local.diskPath).catch(() => null)
    const thumbnail = info && (await this.deps.makeThumbnail(local.diskPath))
    const file = await this.uploadOriginal(local)
    // One number for both forms: if the video did arrive after all, the file will not be a second one.
    const randomId = this.deps.randomIdFor(message, 'main')
    const plays =
      info !== null &&
      (await this.trySend(topicId, randomId, { kind: 'video', file, info, thumbnail }))
    if (!plays) await this.send(topicId, randomId, { kind: 'document', file })
  }

  private async uploadPreview({ diskPath }: LocalFile): Promise<UploadedFile | null> {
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
    randomId: bigint,
    content: OutgoingContent,
  ): Promise<boolean> {
    try {
      await this.send(topicId, randomId, content)
      return true
    } catch (error) {
      if (error instanceof TelegramRefusal) return false
      throw error
    }
  }

  /** Every attempt reads the file from the start. */
  private uploadOriginal(local: LocalFile): Promise<UploadedFile> {
    const bytesBefore = this.progress.bytesDone
    return this.persist(async () => {
      this.update({ bytesDone: bytesBefore })
      const content = await openContent(local)
      try {
        return await this.deps.telegram.upload(content, {
          signal: this.signal,
          onProgress: (sent) => this.update({ bytesDone: bytesBefore + sent, wait: null }),
          ...this.showWaits(),
        })
      } finally {
        await content.close()
      }
    }).finally(() => this.update({ bytesDone: bytesBefore, wait: null }))
  }

  private async send(topicId: number, randomId: bigint, content: OutgoingContent): Promise<void> {
    const { chatId } = this.job
    try {
      await this.persist(() =>
        this.deps.telegram.send({ chatId, topicId, randomId, content }, { signal: this.signal }),
      )
    } catch (error) {
      // An earlier attempt did arrive, only its answer was lost.
      if (!(error instanceof DuplicateMessageError)) throw error
    }
  }

  /** Repeats a request until it gets an answer: waits when Telegram asks or the network is down. */
  private async persist<T>(request: () => Promise<T>): Promise<T> {
    for (let failures = 0; ;) {
      this.signal.throwIfAborted()
      try {
        return await request()
      } catch (error) {
        this.signal.throwIfAborted()
        if (error instanceof FloodWaitError) {
          await this.wait('flood', error.seconds)
        } else if (error instanceof ConnectionLostError) {
          failures += 1
          if (failures % SUSPICIOUS_FAILURES === 0 && (await this.isOnline())) {
            throw new TelegramRefusal('NO_ANSWER')
          }
          await this.wait('no-connection', Math.min(2 ** (failures - 1), MAX_RETRY_PAUSE_S))
        } else {
          throw error
        }
      }
    }
  }

  private async wait(reason: UploadWait['reason'], seconds: number): Promise<void> {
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
  private async explainRefusal(topicId: number): Promise<void> {
    const { signal } = this
    await this.checkChat()
    const topics = await this.persist(() =>
      this.deps.telegram.listTopics(this.job.chatId, { signal }),
    )
    const topic = topics.find(({ id }) => id === topicId)
    if (!topic) throw new TopicLost('topic-gone')
    if (topic.isClosed) throw new TopicLost('topic-closed')
    this.refusalsInRow += 1
    if (this.refusalsInRow >= MAX_REFUSALS_IN_ROW) throw new Stopped('refused')
  }

  private fail(title: string, file: TopicFile, reason: UploadIssueReason): void {
    this.report.failed.push({ path: [title, ...file.folder, file.name], reason })
    this.finishFile(file)
  }

  private finishFile({ size }: TopicFile): void {
    const { filesDone, bytesDone } = this.progress
    this.update({ filesDone: filesDone + 1, bytesDone: bytesDone + size })
  }

  private update(changes: Partial<UploadProgress>): void {
    this.progress = { ...this.progress, ...changes }
    this.deps.onProgress?.(this.progress)
  }
}

function waitFor(reason: UploadWait['reason'], seconds: number): UploadWait {
  return { reason, until: Date.now() + seconds * 1000 }
}
