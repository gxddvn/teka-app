import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'
import { isWindows } from '../testing/windows'
import { makeTempDir } from '../testing/temp-dir'
import { joinCommand, nameParts, partSizes } from './file-parts'

test('the pieces cover the file exactly', () => {
  expect(partSizes(10, 4)).toEqual([4, 4, 2])
  expect(partSizes(8, 4)).toEqual([4, 4])
  expect(partSizes(3, 4)).toEqual([3])
  expect(nameParts('відео.mov', partSizes(10, 4))).toEqual([
    { name: 'відео.mov.001', offset: 0, size: 4 },
    { name: 'відео.mov.002', offset: 4, size: 4 },
    { name: 'відео.mov.003', offset: 8, size: 2 },
  ])
})

test('the names stay in order when there are very many', () => {
  const names = nameParts('a', partSizes(1200, 1)).map(({ name }) => name)
  expect(names.at(8)).toBe('a.0009')
  expect(names.toSorted()).toEqual(names)
})

// The Terminal of the owner runs zsh; the server that checks a pull request has no such shell.
const SHELL = process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh'

// The command for Windows is TEKA-055.
test.skipIf(isWindows).each([
  ["Сім'я на морі $(1).mov", 12],
  ['звичайне.bin', 1003],
  ['-дефіс.bin', 2],
])('the command puts «%s» together again', async (name, count) => {
  const folder = await makeTempDir()
  const bytes = randomBytes(count * 3 - 1)
  for (const { name: piece, offset, size } of nameParts(name, partSizes(bytes.length, 3))) {
    await writeFile(join(folder, piece), bytes.subarray(offset, offset + size))
  }
  // Something of the owner's lies next to the pieces.
  await writeFile(join(folder, `${name}.txt`), 'чуже')
  await promisify(execFile)(SHELL, ['-c', joinCommand(name, count)], { cwd: folder })
  expect((await readFile(join(folder, name))).equals(bytes)).toBe(true)
})
