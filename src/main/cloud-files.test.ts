import { truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { isWindows } from '../testing/windows'
import { makeTempDir } from '../testing/temp-dir'
import { macCloudFiles, type RunProgram } from './cloud-files'

const DATALESS = 0x4000_0000
const COMPRESSED = 0x20

/** Answers like `stat -f %f`: one number for a file, an error when any of them is missing. */
const fakeStat = (flags: Record<string, number>) =>
  vi.fn<RunProgram>((_program, [, , ...paths]) => {
    const lines = paths.map((path) => flags[path])
    if (lines.includes(undefined)) return Promise.reject(new Error('No such file'))
    return Promise.resolve({ stdout: `${lines.join('\n')}\n` })
  })

describe('files that are only in the cloud', () => {
  test('are told from those that the system has squeezed', async () => {
    const run = fakeStat({ '/a': DATALESS | COMPRESSED, '/b': COMPRESSED, '/c': 0 })
    await expect(macCloudFiles(run).find(['/a', '/b', '/c'])).resolves.toEqual(new Set(['/a']))
    expect(run).toHaveBeenCalledExactlyOnceWith('/usr/bin/stat', ['-f', '%f', '/a', '/b', '/c'])
  })

  test('are found even when one of the files has just disappeared', async () => {
    const run = fakeStat({ '/a': DATALESS, '/c': DATALESS })
    await expect(macCloudFiles(run).find(['/a', '/gone', '/c'])).resolves.toEqual(
      new Set(['/a', '/c']),
    )
  })

  test('are asked about in portions', async () => {
    const paths = Array.from({ length: 450 }, (_, index) => `/${String(index)}`)
    const run = fakeStat(Object.fromEntries(paths.map((path) => [path, DATALESS])))
    await expect(macCloudFiles(run).find(paths)).resolves.toEqual(new Set(paths))
    expect(run).toHaveBeenCalledTimes(3)
  })

  test.runIf(process.platform === 'darwin')('are not mixed up with holes on a Mac', async () => {
    const path = join(await makeTempDir(), 'з дірою.bin')
    await writeFile(path, '')
    await truncate(path, 1_000_000)
    await expect(macCloudFiles().find([path])).resolves.toEqual(new Set())
  })
})

describe('bringing a file', () => {
  test('reads it and gives a big one more time', async () => {
    const run = vi.fn<RunProgram>(() => Promise.resolve({ stdout: 'x' }))
    const { download } = macCloudFiles(run)
    await download('/a.mov', 1000)
    await download('/b.mov', 3_000_000_000)
    expect(run.mock.calls.map(([program, args]) => [program, args])).toEqual([
      ['/usr/bin/head', ['-c', '1', '/a.mov']],
      ['/usr/bin/head', ['-c', '1', '/b.mov']],
    ])
    const [small = 0, big = 0] = run.mock.calls.map(([, , options]) => options?.timeout)
    expect(big).toBeGreaterThan(small)
  })

  test('fails without the name of the file: the error goes to the log', async () => {
    const run = () => Promise.reject(new Error('Command failed: head /Users/me/secret.jpg'))
    await expect(macCloudFiles(run).download('/Users/me/secret.jpg', 1)).rejects.toThrow(
      'The cloud has not given the file',
    )
  })

  // Windows has programs of its own: TEKA-052.
  test.skipIf(isWindows)(
    'works with the real program and ends at once when it is cancelled',
    async () => {
      const path = join(await makeTempDir(), 'a.txt')
      await writeFile(path, 'x')
      await expect(macCloudFiles().download(path, 1)).resolves.toBeUndefined()
      await expect(macCloudFiles().download(`${path}?`, 1)).rejects.toThrow('has not given')
      await expect(macCloudFiles().download(path, 1, AbortSignal.abort())).rejects.toThrow(
        'aborted',
      )
    },
  )
})
