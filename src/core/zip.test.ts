import { open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { forbid, openElsewhere } from '../testing/access'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { allowHoles, isWindows } from '../testing/windows'
import { buildZip, UTF8_FLAG, type ZipEntrySpec, type ZipOptions } from '../testing/zip-builder'
import { listArchive } from './zip'

async function writeZip(content: Buffer | string): Promise<string> {
  const dir = await makeTempDir()
  await writeTree(dir, { 'a.zip': content })
  return join(dir, 'a.zip')
}

async function list(entries: ZipEntrySpec[], options?: ZipOptions) {
  const { files, warnings } = await listArchive(await writeZip(buildZip(entries, options)))
  return { files: files.map((file) => [file.path.join('/'), file.size]), warnings }
}

test('lists files with their unpacked sizes, folders are not files', async () => {
  const result = await list([
    { name: 'Фото/', flags: UTF8_FLAG },
    { name: 'Фото/2020/a.jpg', data: '12345', flags: UTF8_FLAG },
    { name: 'b.txt', data: '1' },
  ])
  expect(result).toEqual({
    files: [
      ['Фото/2020/a.jpg', 5],
      ['b.txt', 1],
    ],
    warnings: [],
  })
})

test('a Mac archive: decomposed UTF-8 without a flag, with system files', async () => {
  const result = await list([
    { name: 'Мій Київ/їжак.jpg'.normalize('NFD') },
    { name: '__MACOSX/Мій Київ/._їжак.jpg'.normalize('NFD') },
    { name: 'Мій Київ/.DS_Store'.normalize('NFD') },
  ])
  expect(result.files).toEqual([['Мій Київ/їжак.jpg'.normalize('NFC'), 0]])
})

test('a Windows archive: code page 866 and backslashes', async () => {
  // «Фото\Єва.txt» in code page 866
  const name = Buffer.from([0x94, 0xae, 0xe2, 0xae, 0x5c, 0xf2, 0xa2, 0xa0, 0x2e, 0x74, 0x78, 0x74])
  expect((await list([{ name, madeBy: 0 }])).files).toEqual([['Фото/Єва.txt', 0]])
})

test.each([
  '../evil.txt',
  'a/../../evil.txt',
  '..\\evil.txt',
  '/etc/passwd',
  'C:\\evil.txt',
  'c:evil',
])('the unsafe name %s is dropped with a warning', async (name) => {
  const { files, warnings } = await list([{ name }, { name: 'ok.txt' }])
  expect(files).toEqual([['ok.txt', 0]])
  expect(warnings).toEqual([{ path: [name.replaceAll('\\', '/')], reason: 'zip-unsafe-path' }])
})

test('dots that lead nowhere are harmless', async () => {
  const { files } = await list([{ name: './a//b.txt' }, { name: 'a/..b.txt' }])
  expect(files).toEqual([
    ['a/b.txt', 0],
    ['a/..b.txt', 0],
  ])
})

test('links and unknown packing methods are reported one by one', async () => {
  const { files, warnings } = await list([
    { name: 'link', data: '/etc/passwd', mode: 0o120777 },
    { name: 'video.mov', method: 9 },
    { name: 'ok.txt' },
  ])
  expect(files).toEqual([['ok.txt', 0]])
  expect(warnings).toEqual([
    { path: ['link'], reason: 'link' },
    { path: ['video.mov'], reason: 'zip-unsupported' },
  ])
})

test('ZIP64: a file and an archive past 4 GB', async () => {
  const { files } = await list([{ name: 'movie.mov', claimedSize: 5_000_000_000 }], { zip64: true })
  expect(files).toEqual([['movie.mov', 5_000_000_000]])
})

test.each([0x1, 0x41])('a password gives a warning, flags %s', async (flags) => {
  await expect(
    list([
      { name: 'a.txt', data: 'x' },
      { name: 'b.txt', data: 'x', flags },
    ]),
  ).resolves.toEqual({
    files: [],
    warnings: [{ path: [], reason: 'zip-encrypted' }],
  })
})

test('damaged archives give a warning', async () => {
  const good = buildZip([
    { name: 'a.txt', data: 'x' },
    { name: 'b.txt', data: 'y' },
  ])
  const brokenList = Buffer.from(good)
  brokenList.write('XXXX', good.indexOf('PK\u0001\u0002', 0, 'latin1'), 'latin1')
  const damaged = ['', 'not a zip', good.subarray(0, good.length - 30), brokenList]
  for (const content of damaged) {
    await expect(listArchive(await writeZip(content))).resolves.toEqual({
      files: [],
      warnings: [{ path: [], reason: 'zip-damaged' }],
    })
  }
})

test('an empty archive is fine', async () => {
  await expect(list([])).resolves.toEqual({ files: [], warnings: [] })
})

test('a Mac archive that hides entries past 65 535 is not trusted', async () => {
  const entries = [{ name: 'a.txt' }, { name: 'b.txt' }, { name: 'c.txt' }]
  await expect(list(entries, { claimedCount: 1 })).resolves.toEqual({
    files: [],
    warnings: [{ path: [], reason: 'zip-overflow' }],
  })
})

test('a Mac archive past 4 GB without ZIP64 is not trusted', async () => {
  const path = join(await makeTempDir(), 'big.zip')
  await writeFile(path, '')
  await allowHoles(path)
  const file = await open(path, 'r+')
  // A hole of 4 GB in front: the file takes no real space, but the 32-bit offset wraps around.
  await file.write(buildZip([{ name: 'a.txt' }]), 0, null, 2 ** 32)
  await file.close()
  await expect(listArchive(path)).resolves.toEqual({
    files: [],
    warnings: [{ path: [], reason: 'zip-overflow' }],
  })
})

test('an archive that cannot be opened', async () => {
  const path = await writeZip(buildZip([{ name: 'a.txt' }]))
  await forbid('reading', path)
  await expect(listArchive(path)).resolves.toMatchObject({ warnings: [{ reason: 'no-access' }] })
  await expect(listArchive(`${path}.gone`)).resolves.toMatchObject({
    warnings: [{ reason: 'unreadable' }],
  })
})

test.runIf(isWindows)('an archive that another program keeps to itself', async () => {
  const path = await writeZip(buildZip([{ name: 'a.txt' }]))
  await openElsewhere(path, true)
  await expect(listArchive(path)).resolves.toMatchObject({ warnings: [{ reason: 'in-use' }] })
})

test('stops when cancelled', async () => {
  const path = await writeZip(buildZip([{ name: 'a.txt' }]))
  await expect(listArchive(path, AbortSignal.abort())).rejects.toThrow('aborted')
})
