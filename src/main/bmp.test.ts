import { expect, test } from 'vitest'
import { describeQuarters, quartersBmp } from '../testing/picture'
import { readBmp } from './bmp'

const look = (file: Buffer) => {
  const picture = readBmp(file)
  return picture && describeQuarters(picture)
}

/** The four quarters again, with a table of colours and `bits` for a pixel. */
function tableBmp(bits: 1 | 4 | 8): Buffer {
  const colours = [0x0000ff, 0x00ff00, 0xff0000, 0xffffff]
  const [width, height] = [10, 6]
  const start = 54 + 2 ** bits * 4
  const row = Math.ceil((width * bits) / 32) * 4
  const file = Buffer.alloc(start + row * height)
  file.write('BM')
  file.writeUInt32LE(start, 10)
  file.writeUInt32LE(40, 14)
  file.writeInt32LE(width, 18)
  // A negative height: the rows go from the top.
  file.writeInt32LE(-height, 22)
  file.writeUInt16LE(bits, 28)
  const known = bits === 1 ? [0x0000ff, 0xffffff] : colours
  known.forEach((colour, index) => file.writeUIntLE(colour, 54 + index * 4, 3))
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (bits === 1 ? 0 : y < 3 ? 0 : 2) + (x < 5 ? 0 : 1)
      const at = start + y * row + ((x * bits) >> 3)
      file[at] = (file[at] ?? 0) | (index << (8 - bits - ((x * bits) % 8)))
    }
  }
  return file
}

test('reads 24 bits and tables of colours', () => {
  expect(look(quartersBmp(30, 20))).toBe('30x20 RG/BW')
  expect(look(tableBmp(8))).toBe('10x6 BG/RW')
  expect(look(tableBmp(4))).toBe('10x6 BG/RW')
  expect(look(tableBmp(1))).toBe('10x6 BW/BW')
})

test('gives nothing for a cut, packed or made-up file', () => {
  const file = quartersBmp(30, 20)
  expect(readBmp(file.subarray(0, 200))).toBeNull()
  expect(readBmp(Buffer.from('BM'))).toBeNull()
  const packed = Buffer.from(file)
  packed.writeUInt32LE(1, 30)
  expect(readBmp(packed)).toBeNull()
  const huge = Buffer.from(file)
  huge.writeInt32LE(2 ** 30, 18)
  expect(readBmp(huge)).toBeNull()
})
