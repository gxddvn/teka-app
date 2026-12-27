import { describe, expect, test } from 'vitest'
import { memoryJournal } from '../testing/state'
import { buildPlan, filesOf } from './plan'
import { buildSources } from './sources'
import type { PlannedSource, ScannedFile, UnpackedArchive } from './types'
import type { MessageSlot } from './upload-journal'
import { uploadRules } from './upload-rules'

const ROOT = '/root'
const CHAT = -1001

const file = (path: string, changes: Partial<ScannedFile> = {}): ScannedFile => ({
  path: path.split('/'),
  diskPath: `${ROOT}/${path}`,
  size: 1,
  modifiedAt: 1000.25,
  ...changes,
})

const archive = (name: string, files: ScannedFile[]): UnpackedArchive => ({
  name,
  diskPath: `${ROOT}/${name}`,
  size: 10,
  modifiedAt: 5,
  files,
})

function plan(files: ScannedFile[], archives: UnpackedArchive[] = []): PlannedSource[] {
  const sources = buildSources({ root: { path: ROOT, name: 'Корінь' }, files, archives })
  return buildPlan(sources, uploadRules()).sources
}

const places = (known: { sources: readonly { files: { place: string }[] }[] }) =>
  known.sources.flatMap(({ files }) => files.map(({ place }) => place))

test('a plan is remembered with every file, title and number', () => {
  const journal = memoryJournal()
  journal.begin(ROOT, CHAT, plan([file('Фото/2020/a.jpg'), file('b.txt')]))

  const known = journal.load(ROOT, CHAT)
  expect(known.sources).toMatchObject([
    {
      kind: 'folder',
      name: 'Фото',
      outcome: null,
      topics: [{ name: 'Фото', title: 'Фото', chatTopicId: null }],
      files: [
        {
          place: '2020/a.jpg',
          size: 1,
          modifiedAt: 1000.25,
          crc32: null,
          isPlanned: true,
          messages: { preview: { status: 'waiting' }, main: { status: 'waiting' } },
        },
      ],
    },
    { kind: 'loose', files: [{ place: 'b.txt', messages: { main: { status: 'waiting' } } }] },
  ])
  const numbers = known.sources.flatMap(({ files }) =>
    files.flatMap(({ messages }) => Object.values(messages).map(({ randomId }) => randomId)),
  )
  expect(new Set(numbers).size).toBe(3)
  expect(known.titleOf({ kind: 'folder', name: 'Фото' }, 'Фото')).toBe('Фото')
  expect(known.titleOf({ kind: 'archive', name: 'Фото' }, 'Фото')).toBeUndefined()
})

test('folders and groups do not mix', () => {
  const journal = memoryJournal()
  journal.begin(ROOT, CHAT, plan([file('a.txt')]))
  expect(journal.load(ROOT, -2).sources).toEqual([])
  expect(journal.load('/other', CHAT).sources).toEqual([])
})

test('a folder that was renamed or moved is still the same one', () => {
  const journal = memoryJournal()
  journal.begin(ROOT, CHAT, plan([file('a.txt')]), '7:1')
  journal.begin(ROOT, -2, plan([file('a.txt')]), '7:1')
  // A folder without a stamp is known only by its path.
  journal.begin('/third', CHAT, plan([file('c.txt')]))
  journal.follow('/other', '8:1')
  journal.follow('/other', null)
  expect(journal.load('/other', CHAT).sources).toEqual([])
  journal.follow('/other', '7:1')
  expect(places(journal.load('/other', CHAT))).toEqual(['a.txt'])
  expect(places(journal.load('/other', -2))).toEqual(['a.txt'])
  expect(journal.load(ROOT, CHAT).sources).toEqual([])
  expect(places(journal.load('/third', CHAT))).toEqual(['c.txt'])
})

describe('the same file', () => {
  test('keeps its numbers in the next plan, a changed one is new', () => {
    const journal = memoryJournal()
    const states = (files: ScannedFile[]) => {
      const sources = plan(files)
      const record = journal.begin(ROOT, CHAT, sources)
      return sources
        .flatMap(({ topics }) => topics.flatMap(filesOf))
        .map((item) => record.files.get(item)?.states.main?.randomId)
    }
    const [same, resized, touched] = states([file('А/1'), file('А/2'), file('А/3')])
    const next = states([
      file('А/1'),
      file('А/2', { size: 2 }),
      file('А/3', { modifiedAt: 1000.5 }),
    ])
    expect(next[0]).toBe(same)
    expect(next[1]).not.toBe(resized)
    expect(next[2]).not.toBe(touched)
    // Nothing of the old versions was sent, so they are gone.
    expect(places(journal.load(ROOT, CHAT))).toHaveLength(3)
  })

  test('from a ZIP is known by its content: its date depends on the time zone', () => {
    const journal = memoryJournal()
    const zipped = (changes: Partial<ScannedFile>) =>
      plan([], [archive('x.zip', [file('a.txt', { crc32: 0, ...changes })])])
    const find = (sources: PlannedSource[]) => {
      const [item] = sources.flatMap(({ topics }) => topics.flatMap(filesOf))
      return item && journal.load(ROOT, CHAT).find({ kind: 'archive', name: 'x.zip' }, item)
    }
    journal.begin(ROOT, CHAT, zipped({}))
    expect(
      find(zipped({ modifiedAt: 3_601_000, diskPath: '/root/_temp/x (2)/a.txt' })),
    ).toBeDefined()
    expect(find(zipped({ crc32: 7 }))).toBeUndefined()
  })
})

describe('unfinished work', () => {
  test('is told with its numbers, the latest first', () => {
    const journal = memoryJournal()
    expect(journal.unfinished(ROOT)).toBeNull()
    journal.begin(ROOT, CHAT, plan([file('a.txt')]))
    journal.begin(ROOT, -2, plan([file('a.txt'), file('b.txt')]))
    expect(journal.unfinished(ROOT)).toEqual({
      chatId: -2,
      chatTitle: null,
      fileCount: 2,
      sentFiles: 0,
    })
    expect(journal.unfinished('/other')).toBeNull()
  })

  test('is over for a source that has left the root, in every group', () => {
    const journal = memoryJournal()
    const sources = plan([file('А/1'), file('Б/2')])
    journal.begin(ROOT, -2, plan([file('А/1')]))
    const record = journal.begin(ROOT, CHAT, sources)
    const [first, second] = sources
    if (!first || !second) throw new Error('No sources')
    record.finishSource(first, { moved: true })
    expect(journal.load(ROOT, -2).sources).toEqual([])
    expect(journal.unfinished(ROOT)).toMatchObject({ chatId: CHAT, fileCount: 1 })
    record.finishSource(second, { moved: false, reason: 'not-all-sent' })
    expect(journal.load(ROOT, CHAT).sources).toMatchObject([{ name: 'Б', outcome: 'not-all-sent' }])
  })

  test('is not forgotten while something has to be sent, even when the folder is gone', async () => {
    const journal = memoryJournal()
    journal.begin(ROOT, CHAT, plan([file('А/1')]))
    await journal.forgetGone(ROOT, () => Promise.resolve(true))
    expect(journal.unfinished(ROOT)).toMatchObject({ fileCount: 1 })
    // The owner has seen that nothing is left of it.
    journal.begin(ROOT, CHAT, [])
    expect(journal.unfinished(ROOT)).toBeNull()
    expect(journal.load(ROOT, CHAT).sources).toEqual([])
  })
})

describe('a file in pieces', () => {
  const big = file('А/велике.bin', { size: 10 })
  const only = (sources: PlannedSource[]) => {
    const [planned] = sources.flatMap(({ topics }) => topics.flatMap(filesOf))
    if (!planned) throw new Error('No file')
    return planned
  }

  test('keeps the pieces it was cut into, whatever the rules are now', () => {
    const journal = memoryJournal()
    const first = plan([big])
    const record = journal.begin(ROOT, CHAT, first)
    expect(record.isCut(only(first))).toBe(false)
    expect(record.cut(only(first), [4, 4, 2])).toEqual([4, 4, 2])
    const { randomId } = record.pieceSlot(only(first), 1).start(5)
    record.pieceSlot(only(first), 1).confirm(6)

    const second = plan([big])
    const again = journal.begin(ROOT, CHAT, second)
    expect(again.isCut(only(second))).toBe(true)
    expect(again.cut(only(second), [5, 5])).toEqual([4, 4, 2])
    expect(again.pieceSlot(only(second), 1).state).toMatchObject({ status: 'done', randomId })
    expect(again.pieceSlot(only(second), 2).state.status).toBe('waiting')
    expect(again.isTaken(6)).toBe(true)
    expect(again.isSent(only(second))).toBe(false)
  })

  test('is sent only when every piece is', () => {
    const journal = memoryJournal()
    const sources = plan([big])
    const record = journal.begin(ROOT, CHAT, sources)
    const planned = only(sources)
    expect(() => record.joinPieces(planned)).toThrow('Not every piece')
    record.cut(planned, [5, 5])
    record.pieceSlot(planned, 1).start(1)
    record.pieceSlot(planned, 1).confirm(2)
    record.pieceSlot(planned, 2).start(2)
    expect(() => record.joinPieces(planned)).toThrow('Not every piece')
    expect(journal.unfinished(ROOT)).toMatchObject({ fileCount: 1, sentFiles: 0 })
    record.pieceSlot(planned, 2).confirm(3)
    record.joinPieces(planned)
    expect(record.isSent(planned)).toBe(true)
    expect(journal.load(ROOT, CHAT).sources[0]?.files[0]?.messages.main?.status).toBe('done')
  })

  test('is not forgotten while a part of it is in Telegram', () => {
    const journal = memoryJournal()
    const sources = plan([big, file('А/інше.txt')])
    const record = journal.begin(ROOT, CHAT, sources)
    record.cut(only(sources), [5, 5])
    record.pieceSlot(only(sources), 1).start(1)
    journal.begin(ROOT, CHAT, plan([file('А/інше.txt')]))
    expect(places(journal.load(ROOT, CHAT))).toEqual(['велике.bin', 'інше.txt'])
  })
})

describe('what is in the group for good', () => {
  const photo = file('Фото/2020/a.jpg', { size: 10 })
  const all = (sources: PlannedSource[]) =>
    sources.flatMap(({ topics }) => topics.flatMap((topic) => filesOf(topic)))
  const begin = (journal = memoryJournal()) => {
    const sources = plan([photo])
    const record = journal.begin(ROOT, CHAT, sources)
    const [topic] = sources[0]?.topics ?? []
    const [planned] = all(sources)
    if (!topic || !planned) throw new Error('No file')
    return { journal, sources, record, topic, planned }
  }

  test('outlives the folder, with the topic, the bytes and the message', () => {
    const { journal, sources, record, topic, planned } = begin()
    record.rememberTopic(topic, 7)
    record.slotOf(planned, 'main').start(1, 'aa')
    expect(journal.findDelivered(CHAT, '2020/a.jpg', 10)).toEqual([])
    record.slotOf(planned, 'main').confirm(2)
    for (const source of sources) record.finishSource(source, { moved: true })
    expect(journal.load(ROOT, CHAT).sources).toEqual([])
    const parts = [{ size: 10, sha256: 'aa', messageId: 2 }]
    expect(journal.findDelivered(CHAT, '2020/a.jpg', 10)).toEqual([{ chatTopicId: 7, parts }])
    for (const [chat, path, size] of [
      [CHAT - 1, '2020/a.jpg', 10],
      [CHAT, 'a.jpg', 10],
      [CHAT, '2020/a.jpg', 11],
    ] as const) {
      expect(journal.findDelivered(chat, path, size)).toEqual([])
    }
  })

  test('is not remembered when the bytes or the message are not known for sure', () => {
    const attempts: ((slot: MessageSlot) => void)[] = [
      // Only that it has arrived.
      (slot) => {
        slot.start(1, 'aa')
        slot.confirm(null)
      },
      // The first version did not count hashes.
      (slot) => {
        slot.start(1)
        slot.confirm(2)
      },
      // Two attempts with different bytes, and either of them may be the one that has arrived.
      (slot) => {
        slot.start(1, 'aa')
        slot.start(1, 'bb')
        slot.confirm(2)
      },
    ]
    for (const attempt of attempts) {
      const { journal, record, topic, planned } = begin()
      record.rememberTopic(topic, 7)
      attempt(record.slotOf(planned, 'main'))
      expect(record.isSent(planned)).toBe(true)
      expect(journal.findDelivered(CHAT, '2020/a.jpg', 10)).toEqual([])
    }
  })

  test('is taken for sent in another folder, but only while nothing is on its way', () => {
    const recalled = { chatTopicId: 7, parts: [{ size: 10, sha256: 'aa', messageId: 2 }] }
    const { journal, record, planned } = begin()
    const sources = plan([photo])
    const again = journal.begin(ROOT, CHAT, sources, null, {
      recalled: new Map(all(sources).map((item) => [item, recalled])),
    })
    const known = journal.load(ROOT, CHAT).sources[0]
    expect(known?.topics).toMatchObject([{ chatTopicId: 7 }])
    expect(known?.files).toMatchObject([
      { messages: { preview: { status: 'skipped' }, main: { status: 'done', messageId: 2 } } },
    ])
    expect(all(sources).every((item) => again.isSent(item))).toBe(true)

    record.slotOf(planned, 'main').start(1, 'aa')
    const third = plan([photo])
    const last = journal.begin(ROOT, CHAT, third, null, {
      recalled: new Map(all(third).map((item) => [item, recalled])),
    })
    expect(all(third).some((item) => last.isSent(item))).toBe(false)
  })

  test('goes once more with new numbers, and the wish of the owner is kept', () => {
    const { journal, record, planned } = begin()
    const { randomId } = record.slotOf(planned, 'main').start(1, 'aa')
    record.slotOf(planned, 'main').confirm(2)
    const sources = plan([photo])
    const reset = new Map(all(sources).map((file) => [file, null]))
    journal.begin(ROOT, CHAT, sources, null, { reset, isAgain: true })
    const [known] = journal.load(ROOT, CHAT).sources[0]?.files ?? []
    expect(known).toMatchObject({ isAgain: true, messages: { main: { status: 'waiting' } } })
    expect(known?.messages.main?.randomId).not.toBe(randomId)
    // The next launch does not know the wish, but the journal does.
    journal.begin(ROOT, CHAT, plan([photo]))
    expect(journal.load(ROOT, CHAT).sources[0]?.files).toMatchObject([{ isAgain: true }])
  })
})
