import { execFileSync } from 'node:child_process'
import { chmod, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { expect, test } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { scanFolder } from './scan'

const paths = (items: { path: string[] }[]) => items.map((item) => item.path.join('/'))

test('reads a tree with Cyrillic names, spaces and 5 levels', async () => {
  const root = await makeTempDir()
  await writeTree(root, {
    'Фото/2020/День народження/Ранок/Кухня/кава 1.jpg': '12345',
    'Фото/обкладинка.jpg': '123',
    'Мої відео/літо.mov': '1',
    'нотатка.txt': '',
  })
  const { files, archives, warnings } = await scanFolder(root)
  expect(files.map((file) => [file.path.join('/'), file.size])).toEqual([
    ['нотатка.txt', 0],
    ['Мої відео/літо.mov', 1],
    ['Фото/обкладинка.jpg', 3],
    ['Фото/2020/День народження/Ранок/Кухня/кава 1.jpg', 5],
  ])
  expect(archives).toEqual([])
  expect(warnings).toEqual([])
})

test('gives composed names but keeps the exact path on disk', async () => {
  const root = await makeTempDir()
  const folder = 'Київ'.normalize('NFD')
  const file = 'йод.txt'.normalize('NFD')
  await writeTree(root, { [`${folder}/${file}`]: 'x' })
  const { files } = await scanFolder(root)
  expect(files[0]?.path).toEqual(['Київ'.normalize('NFC'), 'йод.txt'.normalize('NFC')])
  expect(files[0]?.diskPath).toBe(join(root, folder, file))
})

test('sorts numbers by value', async () => {
  const root = await makeTempDir()
  await writeTree(root, { '10/a': 'x', '2/a': 'x', '2/10.jpg': 'x', '2/9.jpg': 'x', '1/a': 'x' })
  const { files } = await scanFolder(root)
  expect(paths(files)).toEqual(['1/a', '2/9.jpg', '2/10.jpg', '2/a', '10/a'])
})

test('skips system files everywhere and service folders only in the root', async () => {
  const root = await makeTempDir()
  await writeTree(root, {
    '_temp/a.jpg': 'x',
    '_Архів/b.jpg': 'x',
    '__MACOSX/c.jpg': 'x',
    '.DS_Store': 'x',
    'Фото/.DS_Store': 'x',
    'Фото/._d.jpg': 'x',
    'Фото/Thumbs.db': 'x',
    'Фото/desktop.ini': 'x',
    'Фото/__MACOSX/e.jpg': 'x',
    'Фото/_temp/f.jpg': 'x',
    'Фото/_Архів/g.jpg': 'x',
  })
  const { files, warnings } = await scanFolder(root)
  expect(paths(files)).toEqual(['Фото/_Архів/g.jpg', 'Фото/_temp/f.jpg'])
  expect(warnings).toEqual([])
})

test('only a ZIP in the root is an archive', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'a.zip': 'x', 'B.ZIP': 'x', 'Фото/c.zip': 'x', 'папка.zip/d.txt': 'x' })
  const { files, archives } = await scanFolder(root)
  expect(paths(archives)).toEqual(['a.zip', 'B.ZIP'])
  expect(paths(files)).toEqual(['папка.zip/d.txt', 'Фото/c.zip'])
})

test('does not follow links, even a loop', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'Фото/a.jpg': 'x' })
  await symlink(root, join(root, 'Фото', 'loop'))
  await symlink(join(root, 'Фото', 'a.jpg'), join(root, 'Фото', 'link.jpg'))
  const { files, warnings } = await scanFolder(root)
  expect(paths(files)).toEqual(['Фото/a.jpg'])
  expect(warnings).toEqual([
    { path: ['Фото', 'link.jpg'], reason: 'link' },
    { path: ['Фото', 'loop'], reason: 'link' },
  ])
})

test('an item without access gives a warning and the walk goes on', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'А/a.jpg': 'x', 'Б/closed.jpg': 'x', 'Б/open.jpg': 'x', 'В/c.jpg': 'x' })
  await chmod(join(root, 'А'), 0o000)
  await chmod(join(root, 'Б', 'closed.jpg'), 0o000)
  const { files, warnings } = await scanFolder(root)
  expect(paths(files)).toEqual(['Б/open.jpg', 'В/c.jpg'])
  expect(warnings).toEqual([
    { path: ['А'], reason: 'no-access' },
    { path: ['Б', 'closed.jpg'], reason: 'no-access' },
  ])
})

test('a pipe is reported, not read', async () => {
  const root = await makeTempDir()
  execFileSync('mkfifo', [join(root, 'pipe')])
  const { files, warnings } = await scanFolder(root)
  expect(files).toEqual([])
  expect(warnings).toEqual([{ path: ['pipe'], reason: 'not-a-file' }])
})

test('throws when the root itself cannot be read', async () => {
  await expect(scanFolder(join(await makeTempDir(), 'gone'))).rejects.toThrow('ENOENT')
})

test('stops when cancelled', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'a/b.txt': 'x' })
  await expect(scanFolder(root, AbortSignal.abort())).rejects.toThrow('aborted')
})

test('10 000 files are scanned without blocking the process', { timeout: 60_000 }, async () => {
  const root = await makeTempDir()
  for (let folder = 0; folder < 20; folder += 1) {
    const names = Array.from({ length: 500 }, (_, file) => `Папка ${folder}/файл ${file}.jpg`)
    await writeTree(root, Object.fromEntries(names.map((name) => [name, 'x'])))
  }
  const delay = monitorEventLoopDelay({ resolution: 5 })
  delay.enable()
  const { files } = await scanFolder(root)
  delay.disable()
  expect(files).toHaveLength(10_000)
  expect(files[10]?.path).toEqual(['Папка 0', 'файл 10.jpg'])
  // The window stops responding only when main is busy for much longer than this.
  expect(delay.max / 1e6).toBeLessThan(250)
})
