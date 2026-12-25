import { crc32 } from 'node:zlib'
import { expect, test } from 'vitest'
import { uint32 } from '../testing/zip-builder'
import { decodeCp866, decodeEntryName } from './zip-names'

const MAC = 3 << 8
const WINDOWS = 0

function decode(
  raw: Buffer,
  versionMadeBy: number,
  extra: Partial<{ flag: number; field: Buffer }> = {},
) {
  return decodeEntryName({
    fileNameRaw: raw,
    versionMadeBy,
    generalPurposeBitFlag: extra.flag ?? 0,
    extraFields: extra.field ? [{ id: 0x7075, data: extra.field }] : [],
  })
}

/** The inverse of the code page table, so the tests can write Windows names as text. */
function cp866(text: string): Buffer {
  const table = decodeCp866(Buffer.from(Array.from({ length: 256 }, (_, byte) => byte)))
  return Buffer.from(Array.from(text, (char) => table.indexOf(char)))
}

test('the code page table matches the standard one', () => {
  // The standard decoder swaps three control characters, so compare from the space up.
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, byte) => byte)).subarray(0x20)
  const printable = bytes.filter((byte) => byte !== 0x7f)
  expect(decodeCp866(Buffer.from(printable))).toBe(new TextDecoder('ibm866').decode(printable))
})

test.each(['Фото/День народження.jpg', 'Єва/їжа.txt', 'яма.txt', 'рад', 'ем', 'plain.txt'])(
  'a Windows name without a mark: %s',
  (name) => {
    expect(decode(cp866(name), WINDOWS)).toBe(name)
  },
)

test.each(['Фото/їжак.jpg', 'John’s photo.jpg', '写真.jpg', 'plain.txt'])(
  'a Mac name in UTF-8 without the flag: %s',
  (name) => {
    expect(decode(Buffer.from(name), MAC)).toBe(name)
  },
)

test('UTF-8 without the flag from a Windows program', () => {
  expect(decode(Buffer.from('Фото/літо.jpg'), WINDOWS)).toBe('Фото/літо.jpg')
})

test('the UTF-8 flag wins', () => {
  expect(decode(Buffer.from('写真'), WINDOWS, { flag: 0x800 })).toBe('写真')
})

test('the Info-ZIP Unicode name is used only when it belongs to this name', () => {
  const raw = Buffer.from('????.txt')
  const field = (crc: number) =>
    Buffer.concat([Buffer.from([1]), uint32(crc), Buffer.from('Ґанок.txt')])
  expect(decode(raw, WINDOWS, { field: field(crc32(raw)) })).toBe('Ґанок.txt')
  expect(decode(raw, WINDOWS, { field: field(1) })).toBe('????.txt')
})
