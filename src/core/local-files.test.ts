import { appendFile, chmod, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG, type ZipEntrySpec } from '../testing/zip-builder'
import { LocalFiles, openContent, type LocalFile, type OpenContent } from './local-files'
import type { FileProblem, TopicFile } from './types'

async function readAll(content: OpenContent, step = 7): Promise<string> {
  const chunks: Buffer[] = []
  for (;;) {
    const chunk = Buffer.alloc(step)
    const length = await content.read(chunk)
    if (length === 0) return Buffer.concat(chunks).toString()
    chunks.push(chunk.subarray(0, length))
  }
}

const problem = (value: FileProblem) => expect.objectContaining({ problem: value }) as Error

describe('a file on the disk', () => {
  async function setup(text = 'привіт, світе') {
    const dir = await makeTempDir()
    const diskPath = join(dir, 'лист.txt')
    await writeFile(diskPath, text)
    const { size, mtimeMs } = await stat(diskPath)
    const file: LocalFile = { name: 'лист.txt', diskPath, size, modifiedAt: mtimeMs }
    return { file, diskPath }
  }

  test('is read from the start to the end', async () => {
    const { file } = await setup()
    const content = await openContent(file)
    expect(content).toMatchObject({ name: 'лист.txt', size: file.size })
    await expect(readAll(content)).resolves.toBe('привіт, світе')
    await content.close()
  })

  test('one that is not like in the plan is not opened', async () => {
    const { file, diskPath } = await setup()
    await expect(openContent({ ...file, modifiedAt: 5 })).rejects.toEqual(problem('changed'))
    await appendFile(diskPath, '!')
    await expect(openContent(file)).rejects.toEqual(problem('changed'))
  })

  test('one that changes while it is being read does not get to the end', async () => {
    const { file, diskPath } = await setup()
    const content = await openContent(file)
    await content.read(Buffer.alloc(4))
    await appendFile(diskPath, '!')
    await expect(readAll(content)).rejects.toEqual(problem('changed'))
    await content.close()
  })

  test('one that is gone or locked has its own reason', async () => {
    const { file, diskPath } = await setup()
    await chmod(diskPath, 0)
    await expect(openContent(file)).rejects.toEqual(problem('no-access'))
    await rm(diskPath)
    await expect(openContent(file)).rejects.toEqual(problem('missing'))
  })
})

describe('a file in a ZIP', () => {
  async function setup(entries: ZipEntrySpec[]) {
    const dir = await makeTempDir()
    const archivePath = join(dir, 'архів.zip')
    await writeTree(dir, { 'temp/': '', 'архів.zip': buildZip(entries) })
    const temp = join(dir, 'temp')
    const files = new LocalFiles(temp)
    const topicFile = (path: string[], data: string): TopicFile => ({
      folder: path.slice(0, -1),
      name: path.at(-1) ?? '',
      size: Buffer.byteLength(data),
      modifiedAt: 0,
      source: { kind: 'archive', archivePath, path, crc32: crc32(data) },
    })
    const read = (file: TopicFile) =>
      files.use(file, async (local) => {
        const content = await openContent(local)
        try {
          return await readAll(content)
        } finally {
          await content.close()
        }
      })
    return { archivePath, temp, files, topicFile, read }
  }

  const entry = (name: string, data: string): ZipEntrySpec => ({ name, data, flags: UTF8_FLAG })

  test('is unpacked for a moment, one at a time', async () => {
    const { temp, files, topicFile, read } = await setup([
      entry('Фото/а.txt', 'перший'),
      entry('Фото/б.txt', 'другий'),
    ])
    await expect(read(topicFile(['Фото', 'а.txt'], 'перший'))).resolves.toBe('перший')
    await expect(read(topicFile(['Фото', 'б.txt'], 'другий'))).resolves.toBe('другий')
    const [unpacked = ''] = await readdir(temp)
    await expect(readdir(join(temp, unpacked))).resolves.toEqual([])
    await files.close()
    await expect(readdir(temp)).resolves.toEqual([])
  })

  test('a strange name never leaves the folder for unpacked files', async () => {
    const name = `${'д'.repeat(400)}.x/../y`.replaceAll('/', ':')
    const { temp, files, topicFile } = await setup([entry(name, 'а')])
    await files.use(topicFile([name], 'а'), async ({ diskPath }) => {
      const [unpacked = ''] = await readdir(temp)
      expect(diskPath.startsWith(join(temp, unpacked, 'file'))).toBe(true)
      await expect(readFile(diskPath, 'utf8')).resolves.toBe('а')
    })
    await files.close()
  })

  test('two files with the same path and size are not mixed up', async () => {
    const { topicFile, read } = await setup([entry('а.txt', 'один'), entry('а.txt', 'інша')])
    await expect(read(topicFile(['а.txt'], 'один'))).resolves.toBe('один')
    await expect(read(topicFile(['а.txt'], 'інша'))).resolves.toBe('інша')
  })

  test('damage is found by the checksum', async () => {
    const { archivePath, topicFile, read } = await setup([entry('а.txt', 'правильно')])
    const bytes = await readFile(archivePath)
    const at = bytes.indexOf('правильно')
    bytes[at] = (bytes[at] ?? 0) ^ 1
    await writeFile(archivePath, bytes)
    await expect(read(topicFile(['а.txt'], 'правильно'))).rejects.toEqual(problem('zip-damaged'))
  })

  test('one that is not there any more counts as changed', async () => {
    const { archivePath, topicFile, read } = await setup([entry('а.txt', 'є')])
    await expect(read(topicFile(['а.txt'], 'є'))).resolves.toBe('є')
    // The owner has replaced the archive after the plan was built.
    await writeFile(archivePath, buildZip([entry('а.txt', 'інший')]))
    await expect(read(topicFile(['а.txt'], 'є'))).rejects.toEqual(problem('changed'))
    await rm(archivePath)
    await expect(read(topicFile(['а.txt'], 'є'))).rejects.toEqual(problem('missing'))
  })
})
