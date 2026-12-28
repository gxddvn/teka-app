import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { isWindows } from '../testing/windows'
import { makeTempDir } from '../testing/temp-dir'
import { UnpackRecordFile } from './unpack-record'

const X = resolve('/root/_temp/x')
const file = (path: string) => ({ path, size: 1, modifiedAt: 2 })

test('gives back what was written', async () => {
  const path = join(await makeTempDir(), 'data', 'unpacked.json')
  await expect(new UnpackRecordFile(path).read()).resolves.toEqual([])
  const folders = [
    { path: resolve('/root/_temp/Архів'), files: [file('Фото/а.jpg'), file('б..txt')] },
  ]
  await new UnpackRecordFile(path).write(folders)
  await expect(new UnpackRecordFile(path).read()).resolves.toEqual(folders)
})

test.each([
  ['not JSON', '{'],
  ['not a list', '{"path":"/root/_temp/x"}'],
  ['nothing', '[null]'],
  ['a folder outside `_temp`', [{ path: resolve('/root/Фото'), files: [] }]],
  ['`_temp` itself', [{ path: resolve('/root/_temp'), files: [] }]],
  ['a way out of `_temp`', [{ path: '/root/_temp/../Фото/_temp/..', files: [] }]],
  ['a relative path', [{ path: '_temp/x', files: [] }]],
  ['a file outside the folder', [{ path: X, files: [file('../../Фото/а.jpg')] }]],
  ['an absolute file', [{ path: X, files: [file('/etc/hosts')] }]],
  ['a file without a date', [{ path: X, files: [{ path: 'а', size: 1 }] }]],
])('ignores %s', async (_case, content) => {
  const path = join(await makeTempDir(), 'unpacked.json')
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
  await expect(new UnpackRecordFile(path).read()).resolves.toEqual([])
})

test.runIf(isWindows).each(['..\\..\\Фото\\а.jpg', 'C:/Windows/а.txt', 'а.txt:потік'])(
  'ignores %j, which leads away on Windows',
  async (name) => {
    const path = join(await makeTempDir(), 'unpacked.json')
    await writeFile(path, JSON.stringify([{ path: X, files: [file(name)] }]))
    await expect(new UnpackRecordFile(path).read()).resolves.toEqual([])
  },
)
