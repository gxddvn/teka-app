import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { LANGUAGES } from '../../shared/language'
import { partsHint } from '../../shared/texts'
import { listTree, writeTree } from '../temp-dir'
import { openTelegramOnDisk } from '../telegram-on-disk'
import { buildZip, UTF8_FLAG } from '../zip-builder'
import { buildApp, launch, removeApp, type LaunchOptions } from './launch'

/**
 * `pnpm test:crash` (TEKA-031). Every launch is a process, so only so many at once. To run two
 * halves side by side (`-t`), give each of them fewer.
 */
const AT_ONCE = Number(process.env['TEKA_CRASH_AT_ONCE'] ?? 5)

const zip = buildZip(
  ['Фото/2.txt', 'Фото/Море/1.jpg', 'Фото/Море/10.txt'].map((name) => ({
    name,
    data: `з архіву: ${name}`,
    flags: UTF8_FLAG,
  })),
)
const FILES = {
  'Фото.zip': zip,
  'Дача/3.txt': 'дача',
  'Дача/Сад/4.jpg': 'сад',
  // The same name and size as the next one: only their ids in Telegram tell them apart.
  'Дача/5.txt': 'ще дім',
  'Дача/Сад/5.txt': 'ще сад',
  // Three pieces and a note over them.
  'Дача/Сад/велике.bin': 'в'.repeat(55),
  '6.txt': 'корінь',
  '7.txt': 'і ще',
}

/** The note over the pieces is the only message that depends on the language of the app. */
const NOTES = LANGUAGES.map(
  (language) => partsHint(language, { name: 'велике.bin', size: 110, parts: 3 }).text,
)

type Server = Pick<LaunchOptions, 'forgetsNumbers' | 'hidesHistory'>

let worlds: string

/** With `earlier` everything has been sent and moved there, and then the files were put back. */
async function makeWorld(earlier?: Awaited<ReturnType<typeof startWorld>>) {
  const { world, chatId } = earlier
    ? { world: await mkdtemp(join(worlds, 'copy-')), chatId: earlier.chatId }
    : await startWorld()
  if (earlier) await cp(earlier.world, world, { recursive: true })
  const root = join(world, 'root')
  await writeTree(root, FILES)
  // The launch that is killed speaks Ukrainian, and the one that finishes the work English.
  const run = (killAt: number, server: Server = {}, lostAnswers = 0) => {
    const language = killAt > 0 ? 'uk' : 'en'
    return launch({ world, chatId, killAt, cancelAt: 0, lostAnswers, language, ...server })
  }
  const runAndCancel = (cancelAt: number, server: Server) =>
    launch({ world, chatId, killAt: 0, cancelAt, lostAnswers: 0, language: 'uk', ...server })
  /** What the group looks like, topic by topic. */
  const inTelegram = () => {
    const { telegram: now } = openTelegramOnDisk(join(world, 'telegram.json'))
    return now.topicsOf(chatId).map(({ title }) => ({
      title,
      messages: now
        .messagesIn(chatId, title)
        .map(({ kind, text, name, sha256 }) =>
          text !== undefined && NOTES.includes(text) ? 'note' : [kind, text ?? name, sha256],
        ),
    }))
  }
  /** Every file of the owner by its content, wherever it is now. */
  const onDisk = async () => {
    const paths = await listTree(root)
    const hashes = paths.map(async (path) => [path, await hashOf(join(root, path))] as const)
    return new Map(await Promise.all(hashes))
  }
  const steps = async () => (await readFile(join(world, 'steps.txt'), 'utf8')).trim().split('\n')
  return { world, chatId, root, run, runAndCancel, inTelegram, onDisk, steps }
}

async function startWorld() {
  const world = await mkdtemp(join(worlds, 'world-'))
  const { telegram } = openTelegramOnDisk(join(world, 'telegram.json'))
  const { id: chatId } = telegram.addChat()
  telegram.addTopic(chatId, { title: 'Дача' })
  return { world, chatId }
}

async function hashOf(path: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(path))
    .digest('hex')
}

/** The same work without a single crash: the measure for all the others. */
let calm: Awaited<ReturnType<typeof runCalmly>>

async function runCalmly(earlier?: Awaited<ReturnType<typeof startWorld>>) {
  const { world, chatId, run, inTelegram, onDisk, steps } = await makeWorld(earlier)
  const before = [...(await onDisk()).values()].sort()
  const count = await run(0)
  return {
    world,
    chatId,
    count: count ?? 0,
    steps: await steps(),
    inTelegram: inTelegram(),
    before,
    after: await onDisk(),
  }
}

/** Nothing is missing and nothing is there twice, in Telegram and on the disk. */
async function expectAllDone(
  { inTelegram, onDisk }: Awaited<ReturnType<typeof makeWorld>>,
  expected = calm,
) {
  expect(inTelegram()).toEqual(expected.inTelegram)
  expect(await onDisk()).toEqual(expected.after)
}

/** Runs the cases a few at a time and names the one that fails. */
async function forEach(cases: number[], work: (item: number) => Promise<void>) {
  const queue = [...cases]
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await work(item)
      } catch (error) {
        queue.length = 0
        const name = calm.steps[item - 1] ?? ''
        throw new Error(`Case ${String(item)} (${name})`, { cause: error })
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
}

beforeAll(async () => {
  worlds = await mkdtemp(join(tmpdir(), 'teka-crash-'))
  await buildApp()
  calm = await runCalmly()
}, 60_000)

afterAll(() => Promise.all([rm(worlds, { recursive: true }), removeApp()]))

test('without a crash everything is sent and moved, and there are enough steps to die at', () => {
  const { count, steps, inTelegram, before, after } = calm
  expect(count).toBe(steps.length)
  expect(inTelegram.map(({ messages }) => messages.length)).toEqual([0, 10, 2, 3, 1])
  expect(inTelegram.flatMap(({ messages }) => messages)).toContain('note')
  expect([...after.keys()]).toEqual(
    Object.keys(FILES)
      .map((path) => `_done/${path}`)
      .sort(),
  )
  expect([...after.values()].sort()).toEqual(before)
  // Unpacking, sending, writing it down, moving and clearing up are all among the steps.
  for (const name of [
    'mkdir in _temp',
    'stream write',
    'rename in _temp',
    'createTopic',
    'createTopic, done',
    'upload',
    'send',
    'send, done',
    'database',
    'database run',
    'rename in _done',
    'unlink in _temp',
    'rmdir in _temp',
    'writeFile',
  ]) {
    expect(steps).toContain(name)
  }
})

describe.each<[string, Server]>([
  ['has forgotten the numbers of messages', { forgetsNumbers: true }],
  ['does not show the history', { hidesHistory: true }],
])('killed at any step, and Telegram %s', (_what, server) => {
  test('the next launch finishes the work', { timeout: 600_000 }, async () => {
    const all = Array.from({ length: calm.count }, (_, index) => index + 1)
    await forEach(all, async (killAt) => {
      const world = await makeWorld()
      expect(await world.run(killAt, server)).toBeNull()
      // Not a single file of the owner is missing at the worst moment.
      const alive = [...(await world.onDisk()).values()]
      expect(alive).toEqual(expect.arrayContaining(calm.before))
      expect(await world.run(0, server)).toBeGreaterThan(0)
      await expectAllDone(world)
    })
  })
})

test('cancelled at any step, the work goes on as if nothing has happened', async () => {
  const all = Array.from({ length: calm.count }, (_, index) => index + 1)
  await forEach(all, async (cancelAt) => {
    const world = await makeWorld()
    // Only the look into the topic can tell what has arrived, or only the number of a message.
    const server = cancelAt % 2 === 0 ? { forgetsNumbers: true } : { hidesHistory: true }
    expect(await world.runAndCancel(cancelAt, server)).toBeGreaterThanOrEqual(calm.count)
    await expectAllDone(world)
  })
}, 600_000)

test('killed at any step, a copy of what is in Telegram is not sent again', async () => {
  const copy = await runCalmly(calm)
  // Not a single new message, and the second copy lies next to the first one.
  expect(copy.inTelegram).toEqual(calm.inTelegram)
  expect(copy.after.size).toBe(2 * calm.after.size)
  const all = Array.from({ length: copy.count }, (_, index) => index + 1)
  await forEach(all, async (killAt) => {
    const world = await makeWorld(calm)
    const server = killAt % 2 === 0 ? { forgetsNumbers: true } : {}
    expect(await world.run(killAt, server)).toBeNull()
    expect(await world.run(0, server)).toBeGreaterThan(0)
    await expectAllDone(world, copy)
  })
}, 600_000)

test('killed again and again, with answers that get lost', { timeout: 600_000 }, async () => {
  const seeds = Array.from({ length: 40 }, (_, index) => index + 1)
  await forEach(seeds, async (seed) => {
    const world = await makeWorld()
    const random = randomFrom(seed)
    const server = seed % 2 === 0 ? { forgetsNumbers: true } : {}
    const kills: number[] = []
    for (let launches = 0; launches < 8; launches += 1) {
      const killAt = 1 + Math.floor(random() * calm.count)
      kills.push(killAt)
      const lost = random() < 0.5 ? 1 : 0
      if ((await world.run(killAt, server, lost)) !== null) break
    }
    try {
      await world.run(0, server)
      await expectAllDone(world)
    } catch (error) {
      throw new Error(`Killed at ${kills.join(', ')}`, { cause: error })
    }
  })
})

/** The same numbers in every run, so a failure can be repeated. */
function randomFrom(seed: number): () => number {
  let state = seed * 2_654_435_761
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2_246_822_519) + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}
