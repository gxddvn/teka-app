import { appendFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { forbid, openElsewhere } from '../testing/access'
import { makeTempDir } from '../testing/temp-dir'
import { isWindows } from '../testing/windows'
import { openContent, type LocalFile, type OpenContent } from './local-files'
import type { FileProblem } from './types'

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

  test('is read piece by piece, and the pieces make the whole', async () => {
    const { file, diskPath } = await setup('0123456789')
    const read = async (offset: number, size: number) => {
      const content = await openContent(file, { name: `лист.txt.${offset}`, offset, size })
      expect(content).toMatchObject({ name: `лист.txt.${offset}`, size })
      const text = await readAll(content, 3)
      await content.close()
      return text
    }
    await expect(Promise.all([read(0, 4), read(4, 4), read(8, 2)])).resolves.toEqual([
      '0123',
      '4567',
      '89',
    ])
    // A change after the piece still makes another version of the whole file.
    const first = await openContent(file, { name: '1', offset: 0, size: 4 })
    await appendFile(diskPath, '!')
    await expect(readAll(first)).rejects.toEqual(problem('changed'))
    await first.close()
    await expect(read(4, 4)).rejects.toEqual(problem('changed'))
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
    const allow = await forbid('reading', diskPath)
    await expect(openContent(file)).rejects.toEqual(problem('no-access'))
    await allow()
    await rm(diskPath)
    await expect(openContent(file)).rejects.toEqual(problem('missing'))
  })

  test.runIf(isWindows)('one that another program keeps to itself is named so', async () => {
    const { file, diskPath } = await setup()
    const close = await openElsewhere(diskPath, true)
    await expect(openContent(file)).rejects.toEqual(problem('in-use'))
    await close()
    await expect(openContent(file).then((content) => content.close())).resolves.toBeUndefined()
  })
})
