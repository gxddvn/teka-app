import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { join, sep } from 'node:path'
import { crc32 } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { forbid, openElsewhere } from '../testing/access'
import { memoryRecord } from '../testing/memory-record'
import { listTree, makeTempDir, writeTree } from '../testing/temp-dir'
import { isWindows } from '../testing/windows'
import { buildZip, UTF8_FLAG, type ZipEntrySpec } from '../testing/zip-builder'
import { clearUnpacked, TempFolder } from './temp-folder'
import { listArchive } from './zip'

const entry = (name: string, data: string): ZipEntrySpec => ({ name, data, flags: UTF8_FLAG })

async function setup(entries: ZipEntrySpec[], name = 'архів.zip') {
  const root = await makeTempDir()
  await writeTree(root, { '_temp/': '', [name]: buildZip(entries) })
  const record = memoryRecord()
  const temp = new TempFolder(root, record)
  const diskPath = join(root, name)
  const list = async (path = diskPath) => {
    const { size, mtimeMs } = await stat(path)
    const { files } = await listArchive(path)
    return { name, diskPath: path, size, modifiedAt: mtimeMs, files }
  }
  const unpack = async () => temp.unpack(await list())
  const tree = () => listTree(temp.path)
  return { root, temp, record, diskPath, list, unpack, tree }
}

describe('unpacking', () => {
  test('gives every file its name, content and date', async () => {
    const { temp, unpack } = await setup([entry('Фото/а.txt', 'перший'), entry('б.txt', 'другий')])
    const { archive, warnings } = await unpack()
    expect(warnings).toEqual([])
    const target = join(temp.path, 'архів/Фото/а.txt')
    const { size, mtimeMs } = await stat(target)
    expect(archive.files[0]).toEqual({
      path: ['Фото', 'а.txt'],
      diskPath: target,
      size,
      modifiedAt: mtimeMs,
      crc32: crc32('перший'),
    })
    await expect(readFile(target, 'utf8')).resolves.toBe('перший')
    expect(new Date(mtimeMs).getFullYear()).toBe(2024)
  })

  test('a path with `../` writes nothing outside', async () => {
    const { root, unpack } = await setup([entry('../../зло.txt', 'х'), entry('ок.txt', 'ок')])
    await unpack()
    await expect(listTree(root)).resolves.toEqual(['_temp/архів/ок.txt', 'архів.zip'])
  })

  test('files that the disk would mix up all stay', async () => {
    const { unpack } = await setup([entry('а.txt', '1'), entry('А.txt', '2'), entry('а.txt', '3')])
    const { archive } = await unpack()
    const contents = await Promise.all(archive.files.map((file) => readFile(file.diskPath, 'utf8')))
    expect(contents).toEqual(['1', '2', '3'])
    expect(archive.files.map(({ path }) => path[0])).toEqual(['а.txt', 'А.txt', 'а.txt'])
  })

  test('a damaged file becomes a warning, the rest goes on', async () => {
    const { diskPath, list, temp, tree } = await setup([
      entry('а.txt', 'правильно'),
      entry('б.txt', 'теж добре'),
    ])
    const bytes = await readFile(diskPath)
    const at = bytes.indexOf('правильно')
    bytes[at] = (bytes[at] ?? 0) ^ 1
    await writeFile(diskPath, bytes)
    const { archive, warnings } = await temp.unpack(await list())
    expect(warnings).toEqual([{ path: ['а.txt'], reason: 'zip-damaged' }])
    expect(archive.files.map(({ path }) => path)).toEqual([['б.txt']])
    await expect(tree()).resolves.toEqual(['архів/б.txt'])
  })

  test('an archive that was replaced after the look inside gives nothing', async () => {
    const { diskPath, list, temp } = await setup([entry('а.txt', 'є')])
    const listed = await list()
    await writeFile(diskPath, buildZip([entry('а.txt', 'інший')]))
    await expect(temp.unpack(listed)).resolves.toMatchObject({
      archive: { files: [] },
      warnings: [{ path: ['а.txt'], reason: 'zip-damaged' }],
    })
    await rm(diskPath)
    await expect(temp.unpack(listed)).resolves.toMatchObject({
      archive: { files: [] },
      warnings: [{ path: [], reason: 'unreadable' }],
    })
  })

  test('names that not every system can take keep their content and their real names', async () => {
    const names = ['10:30?.txt', '10_30_.txt', 'nul.txt', 'Дача./а*.txt', 'Дача /б|.txt', 'в...']
    const { temp, unpack, tree } = await setup(names.map((name) => entry(name, `це ${name}`)))
    const { archive, warnings } = await unpack()
    expect(warnings).toEqual([])
    expect(archive.files.map(({ path }) => path.join('/'))).toEqual(names)
    const contents = archive.files.map(({ diskPath }) => readFile(diskPath, 'utf8'))
    await expect(Promise.all(contents)).resolves.toEqual(names.map((name) => `це ${name}`))
    await expect(tree()).resolves.toHaveLength(names.length)
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
  })

  test('a folder that is already there is not touched', async () => {
    const { root, unpack, tree } = await setup([entry('а.txt', 'з архіву')])
    await writeTree(root, { '_temp/архів/а.txt': 'моє' })
    await unpack()
    await expect(tree()).resolves.toEqual(['архів (2)/а.txt', 'архів/а.txt'])
    await expect(readFile(join(root, '_temp/архів/а.txt'), 'utf8')).resolves.toBe('моє')
  })

  test.each(['..zip', '...zip', '.zip', ' .zip'])(
    'a strange archive name %j stays inside',
    async (name) => {
      const { root, unpack } = await setup([entry('а.txt', 'а')], name)
      const { archive } = await unpack()
      expect(archive.files[0]?.diskPath.startsWith(join(root, '_temp') + sep)).toBe(true)
      const outside = (await listTree(root)).filter((path) => !path.startsWith('_temp/'))
      expect(outside).toEqual([name])
    },
  )
})

describe('cleaning', () => {
  const files = [entry('Фото/а.txt', 'а'), entry('Фото/День/б.txt', 'б'), entry('в.txt', 'в')]

  test('leaves nothing of what was unpacked', async () => {
    const { temp, record, unpack } = await setup(files)
    await unpack()
    expect(record.folders).toHaveLength(1)
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
    expect(record.folders).toEqual([])
  })

  test('removes one archive at a time', async () => {
    const { root, temp, diskPath, list, unpack, tree } = await setup(files)
    await unpack()
    const other = join(root, 'інший.zip')
    await writeFile(other, buildZip([entry('г.txt', 'г')]))
    await temp.unpack({ ...(await list(other)), name: 'інший.zip' })
    await temp.remove(diskPath)
    await expect(tree()).resolves.toEqual(['інший/г.txt'])
    await temp.remove(diskPath)
    await clearUnpacked(temp.record)
    await expect(tree()).resolves.toEqual([])
  })

  test('a file that somebody has put there stays', async () => {
    const { root, temp, unpack, tree } = await setup(files)
    await unpack()
    await writeTree(root, { '_temp/моє.txt': 'х', '_temp/архів/Фото/моє.txt': 'х' })
    await clearUnpacked(temp.record)
    await expect(tree()).resolves.toEqual(['архів/Фото/моє.txt', 'моє.txt'])
  })

  test('a file that somebody has changed stays', async () => {
    const { temp, unpack, tree } = await setup(files)
    const { archive } = await unpack()
    await appendFile(archive.files[0]?.diskPath ?? '', '!')
    const rewritten = archive.files[2]?.diskPath ?? ''
    await writeFile(rewritten, 'г')
    await clearUnpacked(temp.record)
    await expect(tree()).resolves.toEqual(['архів/Фото/а.txt', 'архів/в.txt'])
  })

  test('a link in the place of a folder leads nowhere', async () => {
    const { root, temp, unpack } = await setup(files)
    await unpack()
    // The same files with the same dates, but these belong to the owner.
    await rename(join(temp.path, 'архів/Фото'), join(root, 'Моє'))
    await symlink(join(root, 'Моє'), join(temp.path, 'архів/Фото'))
    await clearUnpacked(temp.record)
    await expect(listTree(join(root, 'Моє'))).resolves.toEqual(['а.txt', 'День/б.txt'].sort())
  })

  test('notes of Finder do not keep a folder', async () => {
    const { root, temp, unpack } = await setup(files)
    await unpack()
    await writeTree(root, { '_temp/архів/.DS_Store': 'х', '_temp/архів/Фото/.DS_Store': 'х' })
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
  })

  test('folders that differ only in case are one folder on this disk', async () => {
    const { temp, record, unpack } = await setup([
      entry('Фото/а.txt', 'а'),
      entry('фото/б.txt', 'б'),
    ])
    await unpack()
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
    expect(record.folders).toEqual([])
  })

  test('works after a crash in the middle of a file', async () => {
    const { root, temp, unpack } = await setup(files)
    await unpack()
    await rm(join(temp.path, 'архів/в.txt'))
    await writeTree(root, { '_temp/архів/.teka-part': 'половина' })
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
  })

  test('a file that cannot be removed is remembered for the next time', async () => {
    const { temp, record, unpack } = await setup(files)
    await unpack()
    const allow = await forbid('changing', join(temp.path, 'архів/Фото'))
    await clearUnpacked(temp.record)
    expect(record.folders).toHaveLength(1)
    await allow()
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
    expect(record.folders).toEqual([])
  })

  test.runIf(isWindows)('a file that is open in another program goes the next time', async () => {
    const { temp, record, unpack } = await setup(files)
    await unpack()
    const close = await openElsewhere(join(temp.path, 'архів/в.txt'))
    await clearUnpacked(temp.record)
    expect(record.folders).toHaveLength(1)
    await close()
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
    expect(record.folders).toEqual([])
  })

  test('dates that the disk cannot keep do not get in the way', async () => {
    const { temp, list } = await setup(files)
    const listed = await list()
    for (const [index, modifiedAt] of [NaN, -5e12, 9e15].entries()) {
      const file = listed.files[index]
      if (file) file.modifiedAt = modifiedAt
    }
    await expect(temp.unpack(listed)).resolves.toMatchObject({ warnings: [] })
    await clearUnpacked(temp.record)
    await expect(readdir(temp.path)).resolves.toEqual([])
  })

  test('waits for a disk that is unplugged', async () => {
    const { root, temp, record, unpack } = await setup(files)
    await unpack()
    await rename(temp.path, join(root, 'далеко'))
    await clearUnpacked(temp.record)
    expect(record.folders).toHaveLength(1)
    await rename(join(root, 'далеко'), temp.path)
    await clearUnpacked(temp.record)
    expect(record.folders).toEqual([])
    await expect(readdir(temp.path)).resolves.toEqual([])
  })

  test('a folder that has gone away is not a problem', async () => {
    const { root, temp, record, unpack } = await setup(files)
    await unpack()
    await rm(join(root, '_temp'), { recursive: true })
    await mkdir(join(root, '_temp'))
    await clearUnpacked(temp.record)
    expect(record.folders).toEqual([])
  })
})
