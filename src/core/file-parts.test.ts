import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { pasteInFolder } from '../testing/shell'
import { isWindows } from '../testing/windows'
import { makeTempDir } from '../testing/temp-dir'
import { joinCommand, joinCommandOnWindows, nameParts, partSizes } from './file-parts'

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

test.each([
  ["Сім'я на морі $(1).mov", 12],
  ['Сім’я `n $n %PATH% [1].mov', 11],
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
  const command = isWindows ? joinCommandOnWindows : joinCommand
  await pasteInFolder(command(name, count), folder)
  expect((await readFile(join(folder, name))).equals(bytes)).toBe(true)
})

test('the command for Windows does not run a name and looks for one that Windows can have', () => {
  expect(joinCommandOnWindows(`Сім’я 'на' "морі": 1.mov`, 3)).toBe(
    "$n=Join-Path $pwd.ProviderPath 'Сім’’я ''на'' _морі__ 1.mov';$o=[IO.File]::Create($n);" +
      "1..3|%{$i=[IO.File]::OpenRead($n+('.{0:d3}' -f $_));$i.CopyTo($o);$i.Close()};$o.Close()",
  )
})
