import { appendFile, chmod, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { makeTempDir } from '../testing/temp-dir'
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
