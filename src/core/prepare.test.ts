import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { forbid } from '../testing/access'
import { FakeCloud } from '../testing/fake-cloud'
import { memoryRecord } from '../testing/memory-record'
import { listTree, makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG, type ZipEntrySpec } from '../testing/zip-builder'
import { summarizePlan } from './plan-summary'
import { prepareFolder, ReadOnlyFolderError, type PrepareDeps } from './prepare'
import { TempFolder } from './temp-folder'
import type { PrepareProgress } from './types'
import { uploadRules } from './upload-rules'

const rules = { ...uploadRules(), maxFileSize: 100, partSize: 60 }
const GIGABYTE = 1_000_000_000

const zip = (...entries: ZipEntrySpec[]) =>
  buildZip(entries.map((entry) => ({ flags: UTF8_FLAG, ...entry })))

async function setup(tree: Record<string, string | Uint8Array>) {
  const root = await makeTempDir()
  await writeTree(root, tree)
  const record = memoryRecord()
  const temp = new TempFolder(root, record)
  const progress: PrepareProgress[] = []
  const prepare = (deps: Partial<PrepareDeps> = {}, signal?: AbortSignal) =>
    prepareFolder(
      { path: root, name: 'Мій архів' },
      {
        rules,
        temp,
        freeSpace: () => Promise.resolve(100 * GIGABYTE),
        onProgress: (state) => progress.push(state),
        ...deps,
      },
      signal,
    )
  const summary = async () => {
    const result = await prepare()
    if (!result.ok) throw new Error('No space')
    return summarizePlan(result.plan, result.warnings, rules)
  }
  return { root, record, progress, prepare, summary }
}

test('a real folder with everything at once', async () => {
  const { root, summary } = await setup({
    'Фото/обкладинка.jpg': 'x'.repeat(10),
    'Фото/2020/a.jpg': 'x'.repeat(20),
    'Відео/великий.mov': 'x'.repeat(101),
    'Відео/малий.mov': 'x'.repeat(5),
    'Порожня/': '',
    'нотатка.txt': 'x',
    'порожній.txt': '',
    '_done/Фото/старе.jpg': 'x',
    '_temp/x.jpg': 'x',
    'Сімʼя_2024.zip': zip(
      { name: 'Сімʼя/Фото/2020/c.jpg', data: 'x'.repeat(40) },
      { name: 'Сімʼя/Музика/пісня.mp3', data: 'x'.repeat(7) },
      { name: 'Сімʼя/лист.pdf', data: 'x'.repeat(3) },
      { name: '../evil.sh', data: 'x' },
    ),
    'зламаний.zip': 'not a zip',
  })

  const plan = await summary()
  expect(plan.sources).toEqual([
    {
      kind: 'archive',
      name: 'Сімʼя_2024.zip',
      hasGaps: true,
      topics: [
        { id: 0, title: 'Сімʼя_2024', fileCount: 1, size: 3, sentFiles: 0 },
        { id: 1, title: 'Музика', fileCount: 1, size: 7, sentFiles: 0 },
        { id: 2, title: 'Фото (Сімʼя_2024)', fileCount: 1, size: 40, sentFiles: 0 },
      ],
    },
    {
      kind: 'folder',
      name: 'Відео',
      hasGaps: false,
      topics: [{ id: 3, title: 'Відео', fileCount: 2, size: 106, sentFiles: 0 }],
    },
    {
      kind: 'folder',
      name: 'Фото',
      hasGaps: false,
      topics: [{ id: 4, title: 'Фото', fileCount: 2, size: 30, sentFiles: 0 }],
    },
    {
      kind: 'loose',
      name: 'Мій архів',
      hasGaps: false,
      topics: [{ id: 5, title: 'Мій архів', fileCount: 1, size: 1, sentFiles: 0 }],
    },
  ])
  expect(plan).toMatchObject({ fileCount: 8, size: 187, leavesBehind: true })
  expect(plan.split).toEqual([{ path: ['Відео', 'великий.mov'], size: 101, parts: 2 }])
  expect(plan.skipped).toEqual([{ path: ['Мій архів', 'порожній.txt'], size: 0, reason: 'empty' }])
  expect(plan.warnings).toEqual([
    { path: ['зламаний.zip'], reason: 'zip-damaged' },
    { path: ['Сімʼя_2024.zip', '../evil.sh'], reason: 'zip-unsafe-path' },
  ])

  await expect(listTree(join(root, '_temp'))).resolves.toEqual([
    'x.jpg',
    'Сімʼя_2024/Сімʼя/Музика/пісня.mp3',
    'Сімʼя_2024/Сімʼя/Фото/2020/c.jpg',
    'Сімʼя_2024/Сімʼя/лист.pdf',
  ])
})

test('an empty folder gives an empty plan and gets the folders of the app', async () => {
  const { root, summary } = await setup({})
  await expect(summary()).resolves.toMatchObject({ sources: [], skipped: [], warnings: [] })
  await expect(readdir(root)).resolves.toEqual(['_done', '_temp'])
})

test('a closed folder does not stop the rest', async () => {
  const { root, summary } = await setup({ 'А/a.txt': 'x', 'Б/b.txt': 'x' })
  await forbid('reading', join(root, 'А'))
  const plan = await summary()
  expect(plan.sources.map(({ name }) => name)).toEqual(['Б'])
  expect(plan.warnings).toEqual([{ path: ['А'], reason: 'no-access' }])
})

test('a folder that cannot be written to is told about at the start', async () => {
  const { root, prepare } = await setup({ 'А/a.txt': 'x' })
  await forbid('changing', root)
  await expect(prepare()).rejects.toBeInstanceOf(ReadOnlyFolderError)
})

test('a file in the place of `_temp` is left alone', async () => {
  const { root, prepare } = await setup({ _temp: 'мій файл' })
  await expect(prepare()).rejects.toBeInstanceOf(ReadOnlyFolderError)
  await expect(readFile(join(root, '_temp'), 'utf8')).resolves.toBe('мій файл')
})

test.each(['_temp', '_done'])('a link in the place of `%s` is not followed', async (name) => {
  const { root, prepare } = await setup({ 'x.zip': zip({ name: 'а.txt', data: 'а' }) })
  const elsewhere = await makeTempDir()
  await symlink(elsewhere, join(root, name))
  await expect(prepare()).rejects.toBeInstanceOf(ReadOnlyFolderError)
  await expect(readdir(elsewhere)).resolves.toEqual([])
})

test.each<[string, Record<string, string | Uint8Array>, boolean]>([
  ['nothing is wrong', {}, false],
  ['a file is empty', { 'А/порожній.txt': '' }, false],
  ['a file goes in pieces', { 'Б/великий.mov': 'x'.repeat(101) }, false],
  ['an archive is damaged', { 'зламаний.zip': 'not a zip' }, true],
])('the plan knows whether something stays for good: %s', async (_what, extra, expected) => {
  const { summary } = await setup({ 'А/a.txt': 'x', ...extra })
  expect((await summary()).leavesBehind).toBe(expected)
})

test('what was left by a launch that ended suddenly is replaced', async () => {
  const { root, prepare, summary } = await setup({ 'x.zip': zip({ name: 'а.txt', data: 'а' }) })
  await prepare()
  await summary()
  await expect(listTree(join(root, '_temp'))).resolves.toEqual(['x/а.txt'])
})

test('the progress names the archive and counts its bytes', async () => {
  const { progress, prepare } = await setup({
    'а.zip': zip({ name: '1.txt', data: '1'.repeat(30) }),
    'б.zip': zip({ name: '2.txt', data: '2'.repeat(12) }),
  })
  await prepare()
  expect(progress[0]).toEqual({ stage: 'scanning', archive: null, size: 0, bytesDone: 0 })
  expect(progress).toContainEqual({ stage: 'unpacking', archive: 'б.zip', size: 42, bytesDone: 30 })
  expect(progress.at(-1)).toEqual({ stage: 'unpacking', archive: 'б.zip', size: 42, bytesDone: 42 })
})

describe('free space', () => {
  const tree = {
    'а.zip': zip({ name: '1.txt', data: 'x' }, { name: '2.txt', data: 'x'.repeat(5000) }),
    'б.zip': zip({ name: '3.txt', data: 'x' }),
    'Фото/a.jpg': 'x'.repeat(50),
  }
  // Every file takes whole blocks: one, two and one.
  const need = 500_000_000 + 4 * 4096

  test('with too little of it nothing is unpacked', async () => {
    const { root, prepare, record } = await setup(tree)
    const result = await prepare({ freeSpace: () => Promise.resolve(need - 1) })
    expect(result).toEqual({ ok: false, need, free: need - 1, cloudSize: 0 })
    await expect(readdir(join(root, '_temp'))).resolves.toEqual([])
    expect(record.folders).toEqual([])
  })

  test('with just enough of it everything goes on', async () => {
    const { prepare } = await setup(tree)
    const result = await prepare({ freeSpace: () => Promise.resolve(need) })
    expect(result).toMatchObject({ ok: true })
  })

  test('nobody asks about it when there is nothing to unpack', async () => {
    const { prepare } = await setup({ 'Фото/a.jpg': 'x' })
    const result = await prepare({ freeSpace: () => Promise.resolve(0) })
    expect(result).toMatchObject({ ok: true })
  })

  test('an archive made to fill the disk is not unpacked', async () => {
    const { root, prepare } = await setup({
      'бомба.zip': zip({ name: '1.txt', claimedSize: 40 * GIGABYTE }),
    })
    await expect(prepare()).resolves.toMatchObject({
      ok: true,
      plan: { sources: [] },
      warnings: [{ path: ['бомба.zip'], reason: 'zip-suspicious' }],
    })
    await expect(readdir(join(root, '_temp'))).resolves.toEqual([])
  })
})

test('a cancelled preparation stops', async () => {
  const { root, prepare } = await setup({ 'x.zip': zip({ name: 'а.txt', data: 'а' }) })
  await expect(prepare({}, AbortSignal.abort())).rejects.toThrow('aborted')
  await mkdir(join(root, 'Нова'))
  await writeFile(join(root, 'Нова', 'б.txt'), 'б')
  await expect(prepare()).resolves.toMatchObject({ ok: true })
})

describe('files that are only in iCloud', () => {
  const inCloud = async (tree: Record<string, string | Uint8Array>, ...away: string[]) => {
    const context = await setup(tree)
    const cloud = new FakeCloud()
    await cloud.takeAway(...away.map((path) => join(context.root, path)))
    return { ...context, cloud }
  }
  const ARCHIVE = zip({ name: 'a.txt', data: 'a' })

  test('are counted in the plan and stay where they are', async () => {
    const { prepare, cloud } = await inCloud(
      { 'Фото/1.jpg': '123', 'Фото/2.jpg': '45', 'Фото/3.jpg': '6' },
      'Фото/1.jpg',
      'Фото/3.jpg',
    )
    const result = await prepare({ cloud })
    if (!result.ok) throw new Error('No space')
    expect(summarizePlan(result.plan, result.warnings, rules)).toMatchObject({
      fileCount: 3,
      inCloud: { files: 2, bytes: 4 },
    })
    expect(cloud.asked).toEqual([])
  })

  test('need free space even when there is nothing to unpack', async () => {
    const { prepare, cloud } = await inCloud({ 'Фото/1.jpg': 'x'.repeat(9000) }, 'Фото/1.jpg')
    const freeSpace = () => Promise.resolve(500_000_000)
    await expect(prepare({ cloud, freeSpace })).resolves.toMatchObject({
      ok: false,
      free: 500_000_000,
      cloudSize: 12_288,
    })
  })

  test('are added to the space for archives', async () => {
    const tree = { 'Фото/1.jpg': 'x'.repeat(9000), 'А.zip': ARCHIVE }
    const { prepare, cloud } = await inCloud(tree, 'Фото/1.jpg')
    const freeSpace = () => Promise.resolve(500_012_288)
    const result = await prepare({ cloud, freeSpace })
    expect(result).toMatchObject({ ok: false, need: 500_016_384, cloudSize: 12_288 })
  })

  test('an archive comes at once, because the plan needs what is inside', async () => {
    const { root, prepare, progress, cloud } = await inCloud({ 'А.zip': ARCHIVE }, 'А.zip')
    await expect(prepare({ cloud })).resolves.toMatchObject({
      ok: true,
      plan: { sources: [{ name: 'А.zip', topics: [{ fileCount: 1 }] }] },
      warnings: [],
    })
    expect(cloud.asked).toEqual([join(root, 'А.zip')])
    expect(progress.map(({ stage }) => stage)).toContain('downloading')
  })

  test('an archive that iCloud has not given is named, and the rest is planned', async () => {
    const tree = { 'А.zip': ARCHIVE, 'Фото/1.jpg': 'x' }
    const { prepare, cloud } = await inCloud(tree, 'А.zip')
    cloud.isReachable = false
    await expect(prepare({ cloud })).resolves.toMatchObject({
      ok: true,
      plan: { sources: [{ name: 'Фото' }] },
      warnings: [{ path: ['А.zip'], reason: 'not-downloaded' }],
    })
  })
})
