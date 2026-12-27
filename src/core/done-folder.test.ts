import { appendFile, readdir, readFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { forbid, openElsewhere } from '../testing/access'
import { memoryRecord } from '../testing/memory-record'
import { listTree, makeTempDir, writeTree } from '../testing/temp-dir'
import { isWindows } from '../testing/windows'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { DoneFolder } from './done-folder'
import { filesOf } from './plan'
import { prepareFolder } from './prepare'
import { TempFolder } from './temp-folder'
import type { PlannedSource, TopicFile } from './types'
import { uploadRules } from './upload-rules'

const zip = (...names: string[]) =>
  buildZip(names.map((name) => ({ name, data: name, flags: UTF8_FLAG })))

async function setup(tree: Record<string, string | Uint8Array>) {
  const root = await makeTempDir()
  await writeTree(root, tree)
  const result = await prepareFolder(
    { path: root, name: 'Корінь' },
    {
      rules: uploadRules(),
      temp: new TempFolder(root, memoryRecord()),
      freeSpace: () => Promise.resolve(1e12),
    },
  )
  if (!result.ok) throw new Error('No space')
  const { sources } = result.plan
  const skipped = result.plan.skipped.map(({ file }) => file)
  const done = new DoneFolder(root, () => new Date(2026, 11, 26))
  const all = (source: PlannedSource) => source.topics.flatMap(filesOf)
  /** Everything was sent except the files with these names. */
  const take = (name: string, ...unsent: string[]) => {
    const source = sources.find((item) => item.name === name)
    if (!source) throw new Error(`No source ${name}`)
    const sent = new Set<TopicFile>(all(source).filter((file) => !unsent.includes(file.name)))
    return done.take(source, sent, skipped)
  }
  const inDone = () => listTree(join(root, '_done'))
  return { root, take, inDone }
}

const MOVED = { moved: true }
const stays = (reason: string, ...changed: string[][]) => ({
  moved: false,
  reason,
  ...(changed.length > 0 ? { changed } : {}),
})

describe('a folder', () => {
  const tree = { 'Дача/а.jpg': 'а', 'Дача/2020/б.jpg': 'бб', 'Дача/.DS_Store': 'х' }

  test('leaves as it is once everything is sent', async () => {
    const { root, take, inDone } = await setup({ ...tree, 'Дача/порожній.txt': '' })
    await expect(take('Дача')).resolves.toEqual(MOVED)
    await expect(inDone()).resolves.toEqual([
      'Дача/.DS_Store',
      'Дача/2020/б.jpg',
      'Дача/а.jpg',
      'Дача/порожній.txt',
    ])
    await expect(readdir(root)).resolves.toEqual(['_done', '_temp'])
    await expect(readFile(join(root, '_done/Дача/2020/б.jpg'), 'utf8')).resolves.toBe('бб')
  })

  test('stays when one file did not get through', async () => {
    const { take, inDone } = await setup(tree)
    await expect(take('Дача', 'б.jpg')).resolves.toEqual(stays('not-all-sent'))
    await expect(inDone()).resolves.toEqual([])
  })

  test('stays when something new has appeared in it', async () => {
    const { root, take } = await setup(tree)
    await writeTree(root, { 'Дача/Нова/в.jpg': 'в' })
    await expect(take('Дача')).resolves.toEqual(stays('changed', ['Дача', 'Нова', 'в.jpg']))
  })

  test('stays when a file was changed after it was sent', async () => {
    const { root, take } = await setup(tree)
    await appendFile(join(root, 'Дача/а.jpg'), '!')
    await expect(take('Дача')).resolves.toEqual(stays('not-all-sent', ['Дача', 'а.jpg']))
  })

  test('stays when an empty file has got its bytes after the plan', async () => {
    const { root, take } = await setup({ ...tree, 'Дача/запис.mov': '' })
    await writeTree(root, { 'Дача/запис.mov': 'відео' })
    await expect(take('Дача')).resolves.toEqual(stays('changed', ['Дача', 'запис.mov']))
  })

  test('a file that the owner has deleted does not hold it', async () => {
    const { root, take } = await setup(tree)
    await rm(join(root, 'Дача/а.jpg'))
    await expect(take('Дача', 'а.jpg')).resolves.toEqual(MOVED)
  })

  test('a part that cannot be read holds it, a link does not', async () => {
    const { root, take } = await setup(tree)
    await symlink('/tmp', join(root, 'Дача/посилання'))
    const allow = await forbid('reading', join(root, 'Дача/2020'))
    await expect(take('Дача')).resolves.toEqual(stays('changed'))
    await allow()
    await expect(take('Дача')).resolves.toEqual(MOVED)
  })

  test('one with the same name is never replaced', async () => {
    const { take, inDone } = await setup({
      ...tree,
      '_done/Дача/старе.jpg': 'с',
      '_done/Дача (2026-12-26)/ще.jpg': 'щ',
    })
    await expect(take('Дача')).resolves.toEqual(MOVED)
    await expect(inDone()).resolves.toEqual([
      'Дача (2026-12-26)/ще.jpg',
      'Дача (2026-12-26, 2)/.DS_Store',
      'Дача (2026-12-26, 2)/2020/б.jpg',
      'Дача (2026-12-26, 2)/а.jpg',
      'Дача/старе.jpg',
    ])
  })

  test('one that has disappeared is a failed move', async () => {
    const { root, take } = await setup(tree)
    await rm(join(root, 'Дача'), { recursive: true })
    await expect(take('Дача')).resolves.toEqual(stays('move-failed'))
  })

  test.runIf(isWindows)('waits for the program that has a file of it open', async () => {
    const { root, take, inDone } = await setup(tree)
    const close = await openElsewhere(join(root, 'Дача/2020/б.jpg'))
    await expect(take('Дача')).resolves.toEqual(stays('in-use'))
    await expect(listTree(join(root, 'Дача'))).resolves.toHaveLength(3)
    await close()
    await expect(take('Дача')).resolves.toEqual(MOVED)
    await expect(inDone()).resolves.toHaveLength(3)
  })

  test.runIf(isWindows)('does not notice a program that only looks in', async () => {
    const { root, take } = await setup(tree)
    const close = await openElsewhere(join(root, 'Дача/а.jpg'))
    const result = take('Дача')
    setTimeout(() => void close(), 200)
    await expect(result).resolves.toEqual(MOVED)
  })
})

describe('an archive', () => {
  test('leaves once every file from it is sent', async () => {
    const { root, take, inDone } = await setup({ 'А.zip': zip('а.txt', 'Фото/б.txt') })
    const before = await readFile(join(root, 'А.zip'))
    await expect(take('А.zip')).resolves.toEqual(MOVED)
    await expect(inDone()).resolves.toEqual(['А.zip'])
    await expect(readFile(join(root, '_done/А.zip'))).resolves.toEqual(before)
  })

  test('gets the date before the extension when the name is taken', async () => {
    const { root, take, inDone } = await setup({ 'А.zip': zip('а.txt'), '_done/А.zip': 'старий' })
    await expect(take('А.zip')).resolves.toEqual(MOVED)
    await expect(inDone()).resolves.toEqual(['А (2026-12-26).zip', 'А.zip'])
    await expect(readFile(join(root, '_done/А.zip'), 'utf8')).resolves.toBe('старий')
  })

  test('stays when a file is missing in Telegram', async () => {
    const { take } = await setup({
      'А.zip': zip('а.txt', 'б.txt'),
      'Б.zip': zip('в.txt', '../г.txt'),
    })
    await expect(take('А.zip', 'б.txt')).resolves.toEqual(stays('not-all-sent'))
    // This one was never even unpacked.
    await expect(take('Б.zip')).resolves.toEqual(stays('not-all-sent'))
  })

  test('stays when the owner has replaced it', async () => {
    const { root, take } = await setup({ 'А.zip': zip('а.txt') })
    await writeTree(root, { 'А.zip': zip('а.txt', 'новий.txt') })
    await expect(take('А.zip')).resolves.toEqual(stays('changed'))
  })
})

describe('loose files', () => {
  test('leave one by one, and the rest may follow later', async () => {
    const { root, take, inDone } = await setup({ 'а.txt': 'а', 'б.txt': 'б', 'в.txt': 'в' })
    await expect(take('Корінь', 'б.txt')).resolves.toEqual(stays('not-all-sent'))
    await expect(inDone()).resolves.toEqual(['а.txt', 'в.txt'])
    await expect(take('Корінь')).resolves.toEqual(MOVED)
    await expect(inDone()).resolves.toEqual(['а.txt', 'б.txt', 'в.txt'])
    await expect(readdir(root)).resolves.toEqual(['_done', '_temp'])
  })

  test('one that has changed stays', async () => {
    const { root, take, inDone } = await setup({ 'а.txt': 'а', 'б.txt': 'б' })
    await appendFile(join(root, 'а.txt'), '!')
    await expect(take('Корінь')).resolves.toEqual(stays('changed', ['а.txt']))
    await expect(inDone()).resolves.toEqual(['б.txt'])
  })
})
