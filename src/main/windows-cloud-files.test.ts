import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, test, vi } from 'vitest'
import { DoneFolder } from '../core/done-folder'
import { prepareFolder } from '../core/prepare'
import { checkRootFolder } from '../core/root-folder'
import { scanFolder } from '../core/scan'
import { TempFolder } from '../core/temp-folder'
import { uploadRules } from '../core/upload-rules'
import { memoryRecord } from '../testing/memory-record'
import { giveToCloud } from '../testing/placeholders'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { isWindows } from '../testing/windows'
import type { RunPowerShell } from './powershell'
import { windowsCloudFiles } from './windows-cloud-files'

const ARCHIVE = 0x20
const PINNED = 0x8_0000
/** What OneDrive gives to a file that it has only in the cloud. */
const ONLINE_ONLY = 0x50_1620

describe('files that are only in the cloud', () => {
  test('are told from all others, whatever letters are in the name', async () => {
    const run = vi.fn<RunPowerShell>(() => {
      return Promise.resolve([ONLINE_ONLY, ARCHIVE, PINNED, 0].join('\r\n'))
    })
    const paths = ['C:\\Фото\\й.jpg', 'C:\\б.jpg', 'C:\\в.jpg', 'C:\\зник.jpg']
    await expect(windowsCloudFiles(run).find(paths)).resolves.toEqual(new Set([paths[0]]))
    const input = run.mock.calls[0]?.[1]?.input ?? ''
    expect(input).toMatch(/^[\0-\x7f]+$/)
    expect(JSON.parse(input)).toEqual(paths)
  })

  test('are asked about once, in short lines', async () => {
    const run = vi.fn<RunPowerShell>(() => Promise.resolve(''))
    await windowsCloudFiles(run).find(Array.from({ length: 450 }, (_, index) => `C:\\${index}`))
    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0]?.[1]?.input?.trim().split('\n')).toHaveLength(3)
  })

  test('are ordinary ones when there is no answer', async () => {
    for (const run of [() => Promise.reject(new Error('x')), () => Promise.resolve('32')]) {
      await expect(windowsCloudFiles(run).find(['C:\\а', 'C:\\б'])).resolves.toEqual(new Set())
    }
  })
})

test('a file that does not come has no name in the error: it goes to the log', async () => {
  const run = () => Promise.reject(new Error('Could not find file C:\\Users\\me\\secret.jpg'))
  await expect(windowsCloudFiles(run).download('C:\\Users\\me\\secret.jpg', 1)).rejects.toThrow(
    'The cloud has not given the file',
  )
})

describe.runIf(isWindows)('with the real Windows', { timeout: 60_000 }, () => {
  test('finds the mark among many files', async () => {
    const root = await makeTempDir()
    const names = Array.from({ length: 300 }, (_, index) => `файл ${index} [1] 'є'.txt`)
    await writeTree(root, Object.fromEntries(names.map((name) => [name, 'x'])))
    const paths = names.map((name) => join(root, name))
    const marked = [paths[7] ?? '', paths[250] ?? '']
    for (const path of marked) await promisify(execFile)('attrib', ['+O', path])
    await expect(windowsCloudFiles().find([...paths, `${root}\\зник`])).resolves.toEqual(
      new Set(marked),
    )

    // The same files a hundred times over, as in a big archive.
    const many = Array.from({ length: 100 }, () => paths).flat()
    const started = performance.now()
    await expect(windowsCloudFiles().find(many)).resolves.toEqual(new Set(marked))
    expect(performance.now() - started).toBeLessThan(15_000)
  })

  test('brings a file and ends at once when it is cancelled', async () => {
    const path = join(await makeTempDir(), 'є [1].txt')
    await writeFile(path, 'x')
    const { download } = windowsCloudFiles()
    await expect(download(path, 1)).resolves.toBeUndefined()
    await expect(download(`${path}x`, 1)).rejects.toThrow('has not given')
    await expect(download(path, 1, AbortSignal.abort())).rejects.toThrow('aborted')
    const controller = new AbortController()
    const started = performance.now()
    setTimeout(() => controller.abort(), 20)
    await expect(download(path, 1, controller.signal)).rejects.toThrow('aborted')
    expect(performance.now() - started).toBeLessThan(500)
  })

  test('a folder of OneDrive is a folder, and nothing of it leaves unsent', async () => {
    const root = await makeTempDir()
    await writeTree(root, {
      'Дача/2020/тут.jpg': 'x'.repeat(5000),
      'Дача/2020/там.jpg': 'y'.repeat(9000),
      'лист.txt': 'z'.repeat(5000),
    })
    const away = join(root, 'Дача/2020/там.jpg')
    const marked = ['Дача', 'Дача/2020', 'Дача/2020/тут.jpg', 'лист.txt'].map((path) => {
      return join(root, path)
    })
    await giveToCloud(root, marked, [away])

    await expect(checkRootFolder(root)).resolves.toMatchObject({
      contents: { archives: 0, folders: 1, files: 1 },
    })
    const cloud = windowsCloudFiles()
    const { files, warnings } = await scanFolder(root, undefined, cloud.find)
    expect(warnings).toEqual([])
    expect(files.map(({ path, isInCloud }) => [path.join('/'), isInCloud])).toEqual([
      ['лист.txt', undefined],
      ['Дача/2020/там.jpg', true],
      ['Дача/2020/тут.jpg', undefined],
    ])
    await expect(cloud.download(away, 9000)).rejects.toThrow('has not given')

    const result = await prepareFolder(
      { path: root, name: 'Корінь' },
      {
        rules: uploadRules(),
        temp: new TempFolder(root, memoryRecord()),
        freeSpace: () => Promise.resolve(1e12),
        cloud,
      },
    )
    if (!result.ok) throw new Error('No space')
    const [folder] = result.plan.sources
    if (!folder) throw new Error('No folder')
    await expect(new DoneFolder(root).take(folder, new Set())).resolves.toMatchObject({
      moved: false,
      reason: 'not-all-sent',
    })
  })
})
