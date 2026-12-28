import { appendFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { memoryRecord } from '../testing/memory-record'
import { listTree, makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { DoneFolder } from './done-folder'
import { filesOf } from './plan'
import { prepareFolder } from './prepare'
import { clearUnpacked, TempFolder } from './temp-folder'
import { uploadRules } from './upload-rules'

vi.mock('node:fs/promises', async (load) => {
  const real = await load<{ rename: typeof rename; unlink: typeof unlink }>()
  return { ...real, rename: vi.fn(real.rename), unlink: vi.fn(real.unlink) }
})

// The retries are only for Windows, and the rest of the code is the same on every system.
beforeEach(() => vi.stubGlobal('process', { ...process, platform: 'win32' }))
afterEach(() => void vi.unstubAllGlobals())

/** Another program holds the file for a moment and changes something before it lets go. */
function heldOnce(call: typeof rename | typeof unlink, change: () => Promise<void>): void {
  vi.mocked(call).mockImplementationOnce(async () => {
    await change()
    throw Object.assign(new Error('held'), { code: 'EBUSY' })
  })
}

async function setup() {
  const root = await makeTempDir()
  const zip = buildZip([{ name: 'Фото/а.txt', data: 'а', flags: UTF8_FLAG }])
  await writeTree(root, { 'Дача/б.txt': 'б', 'лист.txt': 'л', 'Архів.zip': zip })
  const record = memoryRecord()
  const temp = new TempFolder(root, record)
  const result = await prepareFolder(
    { path: root, name: 'Корінь' },
    { rules: uploadRules(), temp, freeSpace: () => Promise.resolve(1e12) },
  )
  if (!result.ok) throw new Error('No space')
  const { sources } = result.plan
  const done = new DoneFolder(root)
  const take = (kind: 'folder' | 'loose' | 'archive') => {
    const source = sources.find((item) => item.kind === kind)
    if (!source) throw new Error(`No ${kind}`)
    return done.take(source, new Set(source.topics.flatMap(filesOf)))
  }
  return { root, record, take }
}

test('a folder that got a new file while it was held stays', async () => {
  const { root, take } = await setup()
  heldOnce(rename, () => writeFile(join(root, 'Дача/новий.txt'), 'н'))
  await expect(take('folder')).resolves.toEqual({
    moved: false,
    reason: 'changed',
    changed: [['Дача', 'новий.txt']],
  })
  await expect(listTree(join(root, 'Дача'))).resolves.toEqual(['б.txt', 'новий.txt'])
})

test.each([
  ['loose', 'лист.txt'],
  ['archive', 'Архів.zip'],
] as const)('a file (%s) that was changed while it was held stays', async (kind, name) => {
  const { root, take } = await setup()
  heldOnce(rename, () => appendFile(join(root, name), '!'))
  await expect(take(kind)).resolves.toMatchObject({ moved: false, reason: 'changed' })
  await expect(listTree(root)).resolves.toContain(name)
})

test('what was only held for a moment leaves', async () => {
  const { root, take } = await setup()
  heldOnce(rename, () => Promise.resolve())
  await expect(take('folder')).resolves.toEqual({ moved: true })
  await expect(listTree(join(root, '_done'))).resolves.toEqual(['Дача/б.txt'])
})

test('an unpacked file that was changed while it was held is not deleted', async () => {
  const { root, record } = await setup()
  const [unpacked] = (await listTree(join(root, '_temp'))).filter((path) => path.endsWith('а.txt'))
  heldOnce(unlink, () => appendFile(join(root, '_temp', unpacked ?? ''), ' і моє'))
  await clearUnpacked(record)
  await expect(listTree(join(root, '_temp'))).resolves.toContain(unpacked)
})
