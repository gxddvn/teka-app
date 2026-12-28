import { chmod, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { TelegramRefusal } from '../core/telegram'
import { PRIVATE_FILE, PRIVATE_FOLDER } from '../testing/access'
import { makeTempDir } from '../testing/temp-dir'
import { LogFile } from './log-file'

const NOON = () => new Date(2026, 0, 5, 12, 7, 9)

async function setup(maxBytes?: number) {
  const folder = join(await makeTempDir(), 'logs')
  const log = new LogFile(folder, { now: NOON, ...(maxBytes ? { maxBytes } : {}) })
  return { folder, log, read: (name = 'teka.log') => readFile(join(folder, name), 'utf8') }
}

test('every line has the time and is on the disk at once', async () => {
  const { log, read } = await setup()
  log.note('Work: moving')
  await expect(read()).resolves.toBe('2026-01-05 12:07:09 Work: moving\n')
})

test('a problem comes with its place in the code', async () => {
  const { log, read } = await setup()
  log.problem('The upload has failed', new TelegramRefusal('TOPIC_CLOSED'))
  const [first, second] = (await read()).split('\n')
  expect(first).toBe('2026-01-05 12:07:09 The upload has failed: TelegramRefusal TOPIC_CLOSED')
  expect(second).toMatch(/^ {4}at .+ \(log-file\.test\.ts:\d+:\d+\)$/)
})

test('only this user can read it', async () => {
  const { folder, log } = await setup()
  log.note('x')
  expect((await stat(join(folder, 'teka.log'))).mode & 0o777).toBe(PRIVATE_FILE)
  expect((await stat(folder)).mode & 0o777).toBe(PRIVATE_FOLDER)
})

test('never grows over the limit: the older half goes away', async () => {
  const { folder, log, read } = await setup(200)
  for (let index = 0; index < 100; index += 1) log.note(`line ${String(index)}`)
  await expect(readdir(folder)).resolves.toEqual(['teka.log', 'teka.old.log'])
  const [old, fresh] = [await read('teka.old.log'), await read()]
  expect(old.length).toBeLessThanOrEqual(200)
  expect(fresh.length).toBeLessThanOrEqual(200)
  // Nothing is lost between the two files.
  const numbers = [...(old + fresh).matchAll(/line (\d+)/g)].map(([, number]) => Number(number))
  expect(numbers).toEqual(numbers.map((_, index) => 100 - numbers.length + index))
})

test('goes on with the log of the previous launch', async () => {
  const { folder, log, read } = await setup()
  log.note('first')
  new LogFile(folder, { now: NOON }).note('second')
  expect((await read()).match(/first|second/g)).toEqual(['first', 'second'])
})

test('a lost folder comes back, and a disk that refuses does not stop the work', async () => {
  const { folder, log, read } = await setup()
  log.note('x')
  await rm(folder, { recursive: true })
  log.note('y')
  await expect(read()).resolves.toContain('y')
  await chmod(join(folder, 'teka.log'), 0o400)
  expect(() => log.note('z')).not.toThrow()
  await rm(folder, { recursive: true })
  await writeFile(folder, 'not a folder')
  expect(() => log.note('z')).not.toThrow()
})
