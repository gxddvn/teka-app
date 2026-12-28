import { rename, symlink } from 'node:fs/promises'
import { join, parse } from 'node:path'
import { expect, test } from 'vitest'
import { forbid } from '../testing/access'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { checkRootFolder, readFolderStamp } from './root-folder'

test('opens a folder and gives its name in composed Unicode', async () => {
  const root = await makeTempDir()
  const onDisk = 'Мій архів'.normalize('NFD')
  await writeTree(root, { [`${onDisk}/`]: '' })
  const path = join(root, onDisk)
  await expect(checkRootFolder(path)).resolves.toEqual({
    ok: true,
    path,
    name: 'Мій архів'.normalize('NFC'),
    contents: { archives: 0, folders: 0, files: 0 },
  })
})

test('counts what waits in the folder, without the own folders of the app', async () => {
  const root = await makeTempDir()
  await writeTree(root, {
    'Фото/а.zip': 'x',
    'Порожня/': '',
    'а.ZIP': 'x',
    'б.zip': 'x',
    'лист.txt': 'x',
    '.DS_Store': 'x',
    '_temp/': '',
    '_done/старе.zip': 'x',
  })
  await expect(checkRootFolder(root)).resolves.toMatchObject({
    contents: { archives: 2, folders: 2, files: 1 },
  })
})

test('a whole disk is called by its letter or stays a slash', async () => {
  const { root } = parse(process.cwd())
  const name = root.replace(/(?<=.)[\\/]$/, '')
  await expect(checkRootFolder(root)).resolves.toMatchObject({ ok: true, name })
})

test('a file instead of a folder', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'photo.jpg': 'x' })
  const path = join(root, 'photo.jpg')
  await expect(checkRootFolder(path)).resolves.toEqual({ ok: false, path, problem: 'not-a-folder' })
})

test('a folder that is already gone', async () => {
  const path = join(await makeTempDir(), 'gone')
  await expect(checkRootFolder(path)).resolves.toEqual({ ok: false, path, problem: 'missing' })
})

test('a link to nowhere counts as gone', async () => {
  const root = await makeTempDir()
  const path = join(root, 'link')
  await symlink(join(root, 'gone'), path)
  await expect(checkRootFolder(path)).resolves.toMatchObject({ problem: 'missing' })
})

test('a folder without access', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'closed/': '' })
  const path = join(root, 'closed')
  await forbid('reading', path)
  await expect(checkRootFolder(path)).resolves.toEqual({ ok: false, path, problem: 'no-access' })
})

test('a folder is known again after it was renamed, another one in its place is not', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'а/': '' })
  const before = await readFolderStamp(join(root, 'а'))
  await rename(join(root, 'а'), join(root, 'б'))
  await writeTree(root, { 'а/': '', 'б/нове.txt': 'x' })
  expect(before).not.toBeNull()
  await expect(readFolderStamp(join(root, 'б'))).resolves.toBe(before)
  await expect(readFolderStamp(join(root, 'а'))).resolves.not.toBe(before)
  await expect(readFolderStamp(join(root, 'в'))).resolves.toBeNull()
})
