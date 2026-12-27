import { createHash } from 'node:crypto'
import { FileProblemError, openContent } from './local-files'
import { filesOf } from './plan'
import { sourceId } from './sources'
import {
  ConnectionLostError,
  FloodWaitError,
  TelegramRefusal,
  type Telegram,
  type TopicMessage,
} from './telegram'
import { topicMatcher } from './topic-match'
import type { PlannedSource, TopicFile } from './types'
import {
  deliveredPath,
  type ContentState,
  type DeliveredFile,
  type DeliveredPart,
  type KnownFile,
  type KnownUpload,
  type UploadJournal,
} from './upload-journal'

export interface RecallDeps {
  /** Gives Telegram to the work; called only when there is something to ask. */
  withTelegram: <T>(work: (telegram: RecallTelegram) => Promise<T>) => Promise<T>
  journal: Pick<UploadJournal, 'findDelivered'>
  /** Files of the folder are being read: so many bytes out of all. */
  onProgress?: (size: number, bytesDone: number) => void
  /** Waits for so many milliseconds. */
  pause: (ms: number, signal: AbortSignal) => Promise<void>
}

export type RecallTelegram = Pick<Telegram, 'getChat' | 'listTopics' | 'getTopic' | 'messagesById'>

export interface Recall {
  /** Files that another copy of the folder has brought to the same topic, byte for byte. */
  recalled: Map<TopicFile, DeliveredFile>
  /**
   * This folder has sent them, but somebody has deleted them in Telegram since then. With the
   * messages that are gone; null when the whole topic is.
   */
  lost: Map<TopicFile, ReadonlySet<number> | null>
}

/** What is said about one topic of the plan before anybody has asked Telegram. */
interface Question {
  title: string
  /** The topic in the group that got files of this one before. */
  chatTopicId: number | null
  /** Files that this folder has sent, at least in part, with all their messages. */
  sent: { file: TopicFile; messageIds: number[]; extraIds: number[] }[]
  candidates: { file: TopicFile; delivered: DeliveredFile[] }[]
}

const MESSAGES_PER_REQUEST = 100
const ATTEMPTS = 3
const RETRY_PAUSE_MS = 2000
const CHUNK_SIZE = 1024 * 1024

/**
 * Finds out which files of the plan are in the group already and which ones are not there any more.
 * A mistake here would take a file for sent and move it away, so everything has to fit: the group,
 * the topic, the path, the size, every byte, and the message has to be there right now. In any
 * doubt the file goes once more. Asks Telegram and reads files only when the journal has a reason.
 *
 * Throws `ConnectionLostError` when there may be such files and nobody can tell: a plan without
 * them would send everything twice.
 */
export async function recallSent(
  chatId: number,
  sources: readonly PlannedSource[],
  known: KnownUpload,
  deps: RecallDeps,
  signal: AbortSignal,
): Promise<Recall> {
  const recall: Recall = { recalled: new Map(), lost: new Map() }
  const questions = collectQuestions(chatId, sources, known, deps.journal)
  if (questions.length === 0) return recall
  try {
    await deps.withTelegram(async (telegram) => {
      const matches = await askTelegram(chatId, questions, recall, telegram, deps, signal)
      await compareFiles(matches, recall, deps, signal)
    })
  } catch (error) {
    signal.throwIfAborted()
    // The upload itself will find out what is wrong with the group.
    if (error instanceof TelegramRefusal) return { recalled: new Map(), lost: new Map() }
    // What this folder has sent is in its journal anyway.
    const isNeeded = questions.some(({ candidates }) => candidates.length > 0)
    if (isNeeded) throw error
  }
  return recall
}

function collectQuestions(
  chatId: number,
  sources: readonly PlannedSource[],
  known: KnownUpload,
  journal: RecallDeps['journal'],
): Question[] {
  const questions: Question[] = []
  for (const source of sources) {
    const id = sourceId(source)
    for (const topic of source.topics) {
      const chatTopicId = known.topicOf(id, topic.name)?.chatTopicId ?? null
      const question: Question = { title: topic.title, chatTopicId, sent: [], candidates: [] }
      for (const file of filesOf(topic)) {
        const same = known.find(id, file)
        const { messageIds, extraIds } = messagesOf(same)
        if (messageIds.length > 0) question.sent.push({ file, messageIds, extraIds })
        if (same?.messages.main?.status === 'done') continue
        // The upload looks for a message on its way by itself, and the wish of the owner comes first.
        if (same?.isAgain || same?.messages.main?.status === 'sending') continue
        // Nobody can compare it without downloading, and that may take hours.
        if (file.isInCloud) continue
        const delivered = journal.findDelivered(chatId, deliveredPath(file), file.size)
        if (delivered.length > 0) question.candidates.push({ file, delivered })
      }
      if (question.sent.length + question.candidates.length > 0) questions.push(question)
    }
  }
  return questions
}

/**
 * Messages with the bytes of the file, and apart from them the preview of a photo and the note over
 * pieces: those are not worth another copy, but come back together with what has to go again.
 */
function messagesOf(
  known: KnownFile | undefined,
): Pick<Question['sent'][number], 'messageIds' | 'extraIds'> {
  const idsOf = (states: (ContentState | undefined)[]) =>
    states.flatMap((state) =>
      state?.status === 'done' && state.messageId !== null ? [state.messageId] : [],
    )
  const { messages = {}, pieces = [] } = known ?? {}
  return {
    messageIds: idsOf([messages.main, ...pieces.filter(({ number }) => number > 0)]),
    extraIds: idsOf([messages.preview, ...pieces.filter(({ number }) => number === 0)]),
  }
}

/** Files whose messages are all in place, with everything that is known about their bytes. */
type Matches = Map<TopicFile, DeliveredFile[]>

async function askTelegram(
  chatId: number,
  questions: Question[],
  { lost }: Recall,
  telegram: RecallTelegram,
  deps: RecallDeps,
  signal: AbortSignal,
): Promise<Matches> {
  const ask = <T>(request: () => Promise<T>) => persist(request, deps.pause, signal)
  const matches: Matches = new Map()
  // Right after a launch the library learns from this how to reach the group.
  if (!(await ask(() => telegram.getChat(chatId, { signal })))) return matches
  const topics = await ask(() => telegram.listTopics(chatId, { signal }))
  const findByTitle = topicMatcher(topics)

  const open: Pick<Question, 'sent' | 'candidates'>[] = []
  for (const { title, chatTopicId, sent, candidates } of questions) {
    if (chatTopicId !== null && !topics.some(({ id }) => id === chatTopicId)) {
      // The list comes in pages, and a topic that moves between them at that moment is in none.
      if (!(await ask(() => telegram.getTopic(chatId, chatTopicId, { signal })))) {
        // Everything that was in the topic has gone with it.
        for (const { file } of sent) lost.set(file, null)
        continue
      }
    }
    const topicId = chatTopicId ?? findByTitle(title).topic?.id
    const here = candidates.flatMap(({ file, delivered }) => {
      const inTopic = delivered.filter((item) => item.chatTopicId === topicId)
      return inTopic.length > 0 ? [{ file, delivered: inTopic }] : []
    })
    open.push({ sent, candidates: here })
  }

  const ids = new Set(
    open.flatMap(({ sent, candidates }) => [
      ...sent.flatMap(({ messageIds, extraIds }) => [...messageIds, ...extraIds]),
      ...candidates.flatMap(({ delivered }) =>
        delivered.flatMap(({ parts }) => parts.map(({ messageId }) => messageId)),
      ),
    ]),
  )
  const messages = new Map<number, TopicMessage | null>()
  for (const page of chunks([...ids], MESSAGES_PER_REQUEST)) {
    const answer = await ask(() => telegram.messagesById(chatId, page, { signal }))
    for (const [id, message] of answer) messages.set(id, message)
  }

  for (const { sent, candidates } of open) {
    for (const { file, messageIds, extraIds } of sent) {
      // Only a clear «it was deleted» counts: without an answer the journal knows better.
      const isGone = (id: number) => messages.get(id) === null
      if (messageIds.some(isGone))
        lost.set(file, new Set([...messageIds, ...extraIds].filter(isGone)))
    }
    for (const { file, delivered } of candidates) {
      const there = delivered.filter(({ parts }) =>
        parts.every((part) => holds(messages.get(part.messageId), part)),
      )
      if (there.length > 0) matches.set(file, there)
    }
  }
  return matches
}

/** Here only a clear «it is there» counts. */
function holds(message: TopicMessage | null | undefined, { size }: DeliveredPart): boolean {
  if (!message?.isMine || message.content.kind !== 'file') return false
  return message.content.size === size
}

async function compareFiles(
  matches: Matches,
  { recalled }: Recall,
  { onProgress }: RecallDeps,
  signal: AbortSignal,
): Promise<void> {
  const size = [...matches.keys()].reduce((sum, file) => sum + file.size, 0)
  let before = 0
  for (const [file, delivered] of matches) {
    const same = await findSame(file, delivered, signal, (bytes) =>
      onProgress?.(size, before + bytes),
    )
    if (same) recalled.set(file, same)
    before += file.size
    onProgress?.(size, before)
  }
}

/** The file is read once for every way in which it was cut, and there is hardly more than one. */
async function findSame(
  file: TopicFile,
  delivered: DeliveredFile[],
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
): Promise<DeliveredFile | null> {
  const layouts = Map.groupBy(delivered, ({ parts }) => parts.map(({ size }) => size).join('+'))
  for (const [first, ...others] of layouts.values()) {
    if (!first) continue
    const hashes = await hashParts(file, first.parts, signal, onBytes).catch((error: unknown) => {
      // The upload will tell what is wrong with the file.
      if (error instanceof FileProblemError) return null
      throw error
    })
    if (!hashes) return null
    const same = [first, ...others].find(({ parts }) =>
      parts.every(({ sha256 }, index) => sha256 === hashes[index]),
    )
    if (same) return same
  }
  return null
}

/** Null when the pieces do not cover exactly the whole file. */
async function hashParts(
  file: TopicFile,
  parts: readonly { size: number }[],
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
): Promise<string[] | null> {
  if (parts.reduce((sum, { size }) => sum + size, 0) !== file.size) return null
  const hashes: string[] = []
  const chunk = new Uint8Array(CHUNK_SIZE)
  let offset = 0
  for (const { size } of parts) {
    const content = await openContent(file, { name: file.name, offset, size })
    try {
      const hash = createHash('sha256')
      for (let position = 0; ;) {
        signal.throwIfAborted()
        const length = await content.read(chunk)
        if (length === 0) break
        hash.update(chunk.subarray(0, length))
        position += length
        onBytes(offset + position)
      }
      hashes.push(hash.digest('hex'))
    } finally {
      await content.close()
    }
    offset += size
  }
  return hashes
}

/** A plan can wait for a while, but not forever: the owner sits in front of it. */
async function persist<T>(
  request: () => Promise<T>,
  pause: RecallDeps['pause'],
  signal: AbortSignal,
): Promise<T> {
  for (let failures = 0; ;) {
    signal.throwIfAborted()
    try {
      return await request()
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof FloodWaitError) {
        await pause(error.seconds * 1000, signal)
        continue
      }
      failures += 1
      if (!(error instanceof ConnectionLostError) || failures === ATTEMPTS) throw error
      await pause(RETRY_PAUSE_MS, signal)
    }
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )
}
