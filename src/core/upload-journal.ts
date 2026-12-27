import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { filesOf } from './plan'
import { sourceId, type KnownTitles, type SourceId } from './sources'
import { inTransaction } from './state-db'
import type {
  FileStamp,
  PlannedSource,
  PlannedTopic,
  SourceKind,
  SourceOutcome,
  StayReason,
  TopicFile,
  UnfinishedUpload,
} from './types'

export type MessageStatus =
  | 'waiting'
  /** It was given to Telegram, but nobody knows yet whether it has arrived. */
  | 'sending'
  | 'done'
  /** Telegram has refused it, or the file could not be read. */
  | 'failed'
  /** It is not needed: no picture could be made of the photo. */
  | 'skipped'

/** A photo makes two messages, everything else only the main one. */
export type MessagePart = 'preview' | 'main'

export interface MessageState {
  status: MessageStatus
  /** Telegram takes a message with this number only once. */
  randomId: bigint
  /** The newest message of the topic before the first attempt: this one can only be newer. */
  afterId: number | null
}

/** One message of a file that is too big for one. Number 0 is the note that stands over them. */
export interface PieceState extends MessageState {
  number: number
  size: number
}

export interface CaptionState extends MessageState {
  status: 'sending' | 'done'
  text: string
  afterId: number
}

export interface KnownFile extends FileStamp {
  id: number
  /** The path in the topic is not kept: `place` is enough to name the file. */
  topicId: number
  place: string
  crc32: number | null
  isPlanned: boolean
  messages: Partial<Record<MessagePart, MessageState>>
  /** Empty for a file that goes as a whole and for one whose turn has not come. */
  pieces: PieceState[]
}

export interface KnownTopic {
  id: number
  name: string
  title: string
  /** The topic in the group; null while it is not known. */
  chatTopicId: number | null
}

export interface KnownSource extends SourceId {
  id: number
  outcome: StayReason | null
  topics: KnownTopic[]
  files: KnownFile[]
}

/**
 * Remembers on the disk what is in Telegram already and what is on its way. Holds only what is
 * still in the root: a source that has left for `_done` is forgotten, so the owner can send it
 * once more by putting it back.
 */
export class UploadJournal {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number = Date.now,
  ) {}

  /** Everything known about the files of this folder in this group. */
  load(root: string, chatId: number): KnownUpload {
    const upload = this.db
      .prepare('select id from upload where root = ? and chat_id = ?')
      .get(root, chatId)
    return new KnownUpload(upload ? this.loadSources(Number(upload['id'])) : [])
  }

  /**
   * Writes down what is going to be sent. What is known about a file stays as long as the file is
   * the same; a file that has changed is a new one. `rootStamp` helps to know the folder again.
   */
  begin(
    root: string,
    chatId: number,
    sources: readonly PlannedSource[],
    rootStamp: string | null = null,
  ): UploadRecord {
    return inTransaction(this.db, () => {
      const upload = this.db
        .prepare(
          `insert into upload (root, root_stamp, chat_id, touched_at) values (?, ?, ?, ?)
           on conflict do update
             set touched_at = excluded.touched_at, root_stamp = excluded.root_stamp
           returning id`,
        )
        .get(root, rootStamp, chatId, this.now())
      const uploadId = Number(upload?.['id'])
      const known = new KnownUpload(this.loadSources(uploadId))
      this.db
        .prepare(
          `update file set is_planned = 0 where topic_id in
           (select topic.id from topic join source on source.id = source_id where upload_id = ?)`,
        )
        .run(uploadId)

      const record = new UploadRecord(this.db, uploadId, root, chatId)
      for (const source of sources) this.planSource(uploadId, source, known, record)
      this.dropUntouched(uploadId)
      for (const row of this.db.prepare('select * from caption where upload_id = ?').all(uploadId))
        record.captions.set(Number(row['chat_topic_id']), {
          text: String(row['text']),
          status: row['status'] as CaptionState['status'],
          randomId: BigInt(String(row['random_id'])),
          afterId: Number(row['after_id']),
        })
      return record
    })
  }

  /** The folder has this path now. Without that everything in a renamed one would go once more. */
  follow(root: string, rootStamp: string | null): void {
    if (rootStamp === null) return
    this.db
      .prepare('update or ignore upload set root = ? where root_stamp = ? and root <> ?')
      .run(root, rootStamp, root)
  }

  /** The latest upload from this folder that has not come to its end. */
  unfinished(root: string): UnfinishedUpload | null {
    const row = this.db
      .prepare(
        `select chat_id, chat_title, count(*) as files, sum(status = 'done') as sent
         from upload
           join source on upload_id = upload.id
           join topic on source_id = source.id
           join file on topic_id = topic.id and is_planned
           join message on file_id = file.id and part = 'main'
         where root = ?
         group by upload.id
         having sent < files or sum(outcome is null) > 0
         order by touched_at desc limit 1`,
      )
      .get(root)
    if (!row) return null
    return {
      chatId: Number(row['chat_id']),
      chatTitle: row['chat_title'] === null ? null : String(row['chat_title']),
      fileCount: Number(row['files']),
      sentFiles: Number(row['sent']),
    }
  }

  /**
   * Forgets sources that have left the root. The app may have been killed right after it moved
   * one of them; a source that still has something to send is never forgotten here.
   */
  async forgetGone(root: string, isGone: (source: KnownSource) => Promise<boolean>): Promise<void> {
    const uploads = this.db.prepare('select id from upload where root = ?').all(root)
    for (const source of uploads.flatMap(({ id }) => this.loadSources(Number(id)))) {
      const isSent = source.files.every(
        ({ isPlanned, messages }) => !isPlanned || messages.main?.status === 'done',
      )
      if (isSent && (await isGone(source))) {
        this.db.prepare('delete from source where id = ?').run(source.id)
      }
    }
    dropEmptyUploads(this.db)
  }

  private planSource(
    uploadId: number,
    source: PlannedSource,
    known: KnownUpload,
    record: UploadRecord,
  ): void {
    const id = sourceId(source)
    const { db } = this
    const row = db
      .prepare(
        `insert into source (upload_id, kind, name) values (?, ?, ?)
         on conflict do update set outcome = null returning id`,
      )
      .get(uploadId, id.kind, id.name)
    const sourceRow = Number(row?.['id'])
    const addFile = db.prepare(
      `insert into file (topic_id, place, size, modified_at, crc32, is_planned)
       values (?, ?, ?, ?, ?, 1)`,
    )
    const keepFile = db.prepare('update file set is_planned = 1, topic_id = ? where id = ?')
    const addMessage = db.prepare(
      `insert into message (file_id, part, status, random_id) values (?, ?, 'waiting', ?)`,
    )
    for (const topic of source.topics) {
      const kept = db
        .prepare(
          `insert into topic (source_id, name, title) values (?, ?, ?)
           on conflict do update set title = excluded.title returning id, chat_topic_id`,
        )
        .get(sourceRow, topic.name, topic.title)
      const topicRow = Number(kept?.['id'])
      const chatTopicId = kept?.['chat_topic_id'] ?? null
      record.topics.set(topic, {
        id: topicRow,
        chatTopicId: chatTopicId === null ? null : Number(chatTopicId),
      })
      for (const message of topic.messages) {
        if (message.kind === 'caption') continue
        const { file, type } = message
        const same = known.find(id, file)
        const states: KnownFile['messages'] = { ...same?.messages }
        const pieces = [...(same?.pieces ?? [])]
        let fileRow = same?.id
        if (fileRow === undefined) {
          const { place, size, modifiedAt, crc32 = null } = file
          fileRow = Number(addFile.run(topicRow, place, size, modifiedAt, crc32).lastInsertRowid)
        } else {
          keepFile.run(topicRow, fileRow)
        }
        for (const part of type === 'photo' ? (['preview', 'main'] as const) : ['main' as const]) {
          if (states[part]) continue
          const state = waitingState()
          addMessage.run(fileRow, part, String(state.randomId))
          states[part] = state
        }
        record.files.set(file, { id: fileRow, states, pieces })
      }
    }
  }

  /** Files that are not planned any more and that Telegram has never seen. */
  private dropUntouched(uploadId: number): void {
    const ofUpload = `source_id in (select id from source where upload_id = ?)`
    this.db
      .prepare(
        `delete from file where not is_planned
           and topic_id in (select id from topic where ${ofUpload})
           and not exists (select 1 from message
             where file_id = file.id and status in ('sending', 'done'))
           and not exists (select 1 from piece
             where file_id = file.id and status in ('sending', 'done'))`,
      )
      .run(uploadId)
    this.db
      .prepare(
        `delete from topic where ${ofUpload}
           and not exists (select 1 from file where topic_id = topic.id)`,
      )
      .run(uploadId)
    this.db
      .prepare(
        `delete from source where upload_id = ?
           and not exists (select 1 from topic where source_id = source.id)`,
      )
      .run(uploadId)
    dropEmptyUploads(this.db)
  }

  private loadSources(uploadId: number): KnownSource[] {
    const sources = new Map<number, KnownSource>()
    for (const row of this.db.prepare('select * from source where upload_id = ?').all(uploadId)) {
      sources.set(Number(row['id']), {
        id: Number(row['id']),
        kind: row['kind'] as SourceKind,
        name: String(row['name']),
        outcome: row['outcome'] as StayReason | null,
        topics: [],
        files: [],
      })
    }
    const sourceOfTopic = new Map<number, KnownSource>()
    const topics = this.db.prepare(
      `select topic.* from topic join source on source.id = source_id where upload_id = ?`,
    )
    for (const row of topics.all(uploadId)) {
      const source = sources.get(Number(row['source_id']))
      if (!source) continue
      const id = Number(row['id'])
      const chatTopicId = row['chat_topic_id'] ?? null
      source.topics.push({
        id,
        name: String(row['name']),
        title: String(row['title']),
        chatTopicId: chatTopicId === null ? null : Number(chatTopicId),
      })
      sourceOfTopic.set(id, source)
    }
    const files = new Map<number, KnownFile>()
    const messages = this.db.prepare(
      `select file.*, part, status, random_id, after_id from file
         join message on file_id = file.id
         join topic on topic.id = topic_id
         join source on source.id = source_id
       where upload_id = ? order by file.id`,
    )
    for (const row of messages.iterate(uploadId)) {
      const id = Number(row['id'])
      const topicId = Number(row['topic_id'])
      let file = files.get(id)
      if (!file) {
        file = {
          id,
          topicId,
          place: String(row['place']),
          size: Number(row['size']),
          modifiedAt: Number(row['modified_at']),
          crc32: row['crc32'] === null ? null : Number(row['crc32']),
          isPlanned: row['is_planned'] === 1,
          messages: {},
          pieces: [],
        }
        files.set(id, file)
        sourceOfTopic.get(topicId)?.files.push(file)
      }
      file.messages[row['part'] as MessagePart] = readState(row)
    }
    const pieces = this.db.prepare(
      `select piece.* from piece
         join file on file.id = file_id
         join topic on topic.id = topic_id
         join source on source.id = source_id
       where upload_id = ? order by file_id, number`,
    )
    for (const row of pieces.iterate(uploadId)) {
      const { number, size } = row
      files
        .get(Number(row['file_id']))
        ?.pieces.push({ ...readState(row), number: Number(number), size: Number(size) })
    }
    return [...sources.values()]
  }
}

/** What earlier launches have left, to compare with what is on the disk now. */
export class KnownUpload {
  private readonly bySource: Map<string, KnownSource>
  private readonly byFile = new Map<string, KnownFile>()
  private readonly byPlace = new Map<string, KnownFile[]>()

  constructor(readonly sources: readonly KnownSource[]) {
    this.bySource = new Map(sources.map((source) => [sourceKey(source), source]))
    for (const source of sources) {
      for (const file of source.files) {
        this.byFile.set(fileKey(source, file), file)
        const versions = this.byPlace.get(placeKey(source, file.place))
        if (versions) versions.push(file)
        else this.byPlace.set(placeKey(source, file.place), [file])
      }
    }
  }

  readonly titleOf: KnownTitles = (source, topicName) =>
    this.bySource.get(sourceKey(source))?.topics.find(({ name }) => name === topicName)?.title

  /** The same file as it was then; undefined for a new or a changed one. */
  find(source: SourceId, file: Pick<TopicFile, 'place' | 'crc32' | keyof FileStamp>) {
    return this.byFile.get(fileKey(source, file))
  }

  /** Everything that has ever been known under this name. */
  versions(source: SourceId, place: string): readonly KnownFile[] {
    return this.byPlace.get(placeKey(source, place)) ?? []
  }

  isSame(a: SourceId, b: SourceId): boolean {
    return sourceKey(a) === sourceKey(b)
  }
}

interface FileEntry extends Pick<KnownFile, 'id' | 'pieces'> {
  states: KnownFile['messages']
}

interface TopicEntry {
  id: number
  chatTopicId: number | null
}

/** One message on its way to Telegram. */
export interface MessageSlot {
  readonly state: MessageState
  /**
   * Has to be called before the message is given to Telegram. A message whose fate is not known
   * keeps its number, one that was refused gets a new one. `afterId` is the newest message of the
   * topic; the caller has made sure that this one is not among the messages before it.
   */
  start(afterId: number): MessageState
  /** Telegram has it. The id is null when only that is known. */
  confirm(messageId: number | null): void
  /** Telegram has clearly said no. */
  refuse(): void
}

/** One upload while it goes on. Every change is on the disk before the method returns. */
export class UploadRecord {
  /** Filled by the journal, which reads and writes the same rows. */
  readonly files = new Map<TopicFile, FileEntry>()
  readonly topics = new Map<PlannedTopic, TopicEntry>()
  readonly captions = new Map<number, CaptionState>()

  constructor(
    private readonly db: DatabaseSync,
    private readonly uploadId: number,
    private readonly root: string,
    private readonly chatId: number,
  ) {}

  isSent(file: TopicFile): boolean {
    return this.files.get(file)?.states.main?.status === 'done'
  }

  /** The name of the group, to show it when Telegram cannot be asked. */
  nameChat(title: string): void {
    this.db.prepare('update upload set chat_title = ? where id = ?').run(title, this.uploadId)
  }

  rememberTopic(topic: PlannedTopic, chatTopicId: number): void {
    const entry = this.topics.get(topic)
    if (!entry || entry.chatTopicId === chatTopicId) return
    this.db.prepare('update topic set chat_topic_id = ? where id = ?').run(chatTopicId, entry.id)
    entry.chatTopicId = chatTopicId
  }

  /** The message in the group belongs to a file that is known to have arrived, from any folder. */
  isTaken(messageId: number): boolean {
    const row = this.db
      .prepare('select 1 from arrived where chat_id = ? and message_id = ?')
      .get(this.chatId, messageId)
    return row !== undefined
  }

  /** The topic in the group that got files of this one before; null when none did. */
  topicOf(topic: PlannedTopic): number | null {
    return this.topics.get(topic)?.chatTopicId ?? null
  }

  /**
   * The topic was deleted in Telegram together with everything in it, so nothing of it is sent.
   * The numbers are new: Telegram remembers the old ones, though the messages are gone.
   */
  forgetTopic(topic: PlannedTopic): void {
    const entry = this.topics.get(topic)
    if (!entry || entry.chatTopicId === null) return
    const { chatTopicId } = entry
    const files = filesOf(topic).flatMap((file) => this.files.get(file) ?? [])
    inTransaction(this.db, () => {
      this.db.prepare('update topic set chat_topic_id = null where id = ?').run(entry.id)
      // Earlier versions of changed files were there too.
      this.db.prepare('delete from file where topic_id = ? and not is_planned').run(entry.id)
      this.db
        .prepare('delete from caption where upload_id = ? and chat_topic_id = ?')
        .run(this.uploadId, chatTopicId)
      const dropPieces = this.db.prepare('delete from piece where file_id = ?')
      const reset = this.db.prepare(
        `update message set status = 'waiting', random_id = ?, after_id = null, message_id = null
         where file_id = ? and part = ?`,
      )
      for (const file of files) {
        for (const part of Object.keys(file.states) as MessagePart[]) {
          const state = waitingState()
          reset.run(String(state.randomId), file.id, part)
          file.states[part] = state
        }
        dropPieces.run(file.id)
        file.pieces = []
      }
    })
    entry.chatTopicId = null
    this.captions.delete(chatTopicId)
  }

  slotOf(file: TopicFile, part: MessagePart): MessageSlot {
    const entry = this.entryOf(file)
    const state = entry.states[part]
    if (!state) throw new Error('The file has no such message')
    const update = this.db.prepare(
      `update message set status = ?, random_id = ?, after_id = ?, message_id = ?
       where file_id = ? and part = ?`,
    )
    return this.slot(
      () => entry.states[part] ?? state,
      (next, messageId) => {
        update.run(next.status, String(next.randomId), next.afterId, messageId, entry.id, part)
        entry.states[part] = next
      },
    )
  }

  /** Some of it may be in Telegram already, so it has to go on in the same pieces. */
  isCut(file: TopicFile): boolean {
    return this.entryOf(file).pieces.length > 0
  }

  /**
   * Writes down how the file is cut and returns the sizes. A file that was cut before keeps its
   * pieces: they have to fit those that are in Telegram.
   */
  cut(file: TopicFile, sizes: readonly number[]): number[] {
    const entry = this.entryOf(file)
    if (entry.pieces.length === 0) {
      const pieces = [0, ...sizes].map((size, number) => ({ ...waitingState(), number, size }))
      const add = this.db.prepare(
        `insert into piece (file_id, number, size, status, random_id)
         values (?, ?, ?, 'waiting', ?)`,
      )
      inTransaction(this.db, () => {
        for (const { number, size, randomId } of pieces) {
          add.run(entry.id, number, size, String(randomId))
        }
      })
      entry.pieces = pieces
    }
    return entry.pieces.slice(1).map(({ size }) => size)
  }

  /** The message with one piece; number 0 is the note over them. */
  pieceSlot(file: TopicFile, number: number): MessageSlot {
    const entry = this.entryOf(file)
    const piece = entry.pieces[number]
    if (!piece) throw new Error('The file has no such piece')
    const update = this.db.prepare(
      `update piece set status = ?, random_id = ?, after_id = ?, message_id = ?
       where file_id = ? and number = ?`,
    )
    return this.slot(
      () => entry.pieces[number] ?? piece,
      (next, messageId) => {
        update.run(next.status, String(next.randomId), next.afterId, messageId, entry.id, number)
        entry.pieces[number] = { ...piece, ...next }
      },
    )
  }

  /** Every piece is in Telegram, and so is the file. Throws when one of them is not. */
  joinPieces(file: TopicFile): void {
    const entry = this.entryOf(file)
    const { pieces } = entry
    const { main } = entry.states
    if (!main || !isWhole(file, pieces)) throw new Error('Not every piece has arrived')
    this.db
      .prepare(`update message set status = 'done' where file_id = ? and part = 'main'`)
      .run(entry.id)
    entry.states.main = { ...main, status: 'done' }
  }

  private entryOf(file: TopicFile): FileEntry {
    const entry = this.files.get(file)
    if (!entry) throw new Error('The file is not in the plan that was written down')
    return entry
  }

  /** `set` puts the state on the disk, with the number of the message when it is known. */
  private slot(
    now: () => MessageState,
    set: (next: MessageState, messageId: number | null) => void,
  ): MessageSlot {
    return {
      get state() {
        return now()
      },
      start: (afterId) => {
        const { status, randomId } = now()
        const number = status === 'failed' ? newRandomId() : randomId
        const next: MessageState = { status: 'sending', randomId: number, afterId }
        set(next, null)
        return next
      },
      confirm: (messageId) =>
        inTransaction(this.db, () => {
          set({ ...now(), status: 'done' }, messageId)
          if (messageId === null) return
          this.db
            .prepare('insert or ignore into arrived (chat_id, message_id) values (?, ?)')
            .run(this.chatId, messageId)
        }),
      refuse: () => set({ ...now(), status: 'failed' }, null),
    }
  }

  /** Nothing to send for this part. */
  skip(file: TopicFile, part: MessagePart): void {
    this.settle(file, part, 'skipped')
  }

  /** The file did not get its turn or could not be read. */
  fail(file: TopicFile): void {
    this.settle(file, 'main', 'failed')
  }

  /** Never touches a message that may be in Telegram already. */
  private settle(file: TopicFile, part: MessagePart, status: 'failed' | 'skipped'): void {
    const entry = this.files.get(file)
    const state = entry?.states[part]
    if (!entry || state?.status !== 'waiting') return
    this.db
      .prepare('update message set status = ? where file_id = ? and part = ?')
      .run(status, entry.id, part)
    entry.states[part] = { ...state, status }
  }

  /** The caption that the next file of the topic would stand under. */
  captionIn(chatTopicId: number): CaptionState | null {
    return this.captions.get(chatTopicId) ?? null
  }

  captionSlot(chatTopicId: number, text: string): MessageSlot {
    const { db, captions, uploadId } = this
    const now = () => {
      const last = captions.get(chatTopicId)
      return last?.text === text ? last : null
    }
    const set = (next: CaptionState) => {
      db.prepare(
        `insert or replace into caption
           (upload_id, chat_topic_id, text, status, random_id, after_id) values (?, ?, ?, ?, ?, ?)`,
      ).run(uploadId, chatTopicId, text, next.status, String(next.randomId), next.afterId)
      captions.set(chatTopicId, next)
      return next
    }
    return {
      get state() {
        return now() ?? waitingState()
      },
      start: (afterId) => {
        const last = now()
        const randomId = last?.status === 'sending' ? last.randomId : newRandomId()
        return set({ text, status: 'sending', randomId, afterId })
      },
      confirm: () => {
        const last = now()
        if (last) set({ ...last, status: 'done' })
      },
      refuse: () => {
        db.prepare('delete from caption where upload_id = ? and chat_topic_id = ?').run(
          uploadId,
          chatTopicId,
        )
        captions.delete(chatTopicId)
      },
    }
  }

  /** What became of a source. One that has left the root is forgotten in every group. */
  finishSource(source: PlannedSource, outcome: SourceOutcome): void {
    const { kind, name } = sourceId(source)
    const uploads = 'select id from upload where root = ?'
    if (outcome.moved) {
      this.db
        .prepare(`delete from source where kind = ? and name = ? and upload_id in (${uploads})`)
        .run(kind, name, this.root)
      dropEmptyUploads(this.db)
    } else {
      this.db
        .prepare('update source set outcome = ? where kind = ? and name = ? and upload_id = ?')
        .run(outcome.reason, kind, name, this.uploadId)
    }
  }
}

function dropEmptyUploads(db: DatabaseSync): void {
  db.exec('delete from upload where not exists (select 1 from source where upload_id = upload.id)')
}

/** The sizes are checked too: nothing may be taken for sent because of a wrong row. */
function isWhole({ size }: FileStamp, pieces: readonly PieceState[]): boolean {
  const parts = pieces.filter(({ number }) => number > 0)
  return (
    parts.length > 0 &&
    parts.every(({ status }) => status === 'done') &&
    parts.reduce((sum, part) => sum + part.size, 0) === size
  )
}

function readState(row: Record<string, unknown>): MessageState {
  return {
    status: row['status'] as MessageStatus,
    randomId: BigInt(String(row['random_id'])),
    afterId: row['after_id'] === null ? null : Number(row['after_id']),
  }
}

function waitingState(): MessageState {
  return { status: 'waiting', randomId: newRandomId(), afterId: null }
}

export function newRandomId(): bigint {
  return randomBytes(8).readBigInt64LE()
}

function sourceKey({ kind, name }: SourceId): string {
  return `${kind}/${name}`
}

function placeKey(source: SourceId, place: string): string {
  return JSON.stringify([sourceKey(source), place])
}

/** The content of a file from a ZIP is known by its checksum, of any other one by its date. */
function fileKey(
  source: SourceId,
  file: { place: string; crc32?: number | null | undefined } & FileStamp,
): string {
  const { place, size, modifiedAt, crc32 = null } = file
  const version = crc32 === null ? ['date', modifiedAt] : ['crc32', crc32]
  return JSON.stringify([sourceKey(source), place, size, ...version])
}
