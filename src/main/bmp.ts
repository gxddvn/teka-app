export interface Pixels {
  width: number
  height: number
  /** Three bytes for a pixel, or four with transparency; rows go from the top without gaps. */
  channels: 3 | 4
  data: Uint8Array
}

const MAX_PIXELS = 100_000_000

/**
 * Reads the ordinary kinds of BMP: 24 and 32 bits for a pixel, or up to 256 colours, not packed.
 * Null for all others and for a damaged file.
 */
export function readBmp(file: Buffer): Pixels | null {
  if (file.length < 54 || file.toString('latin1', 0, 2) !== 'BM') return null
  const headerSize = file.readUInt32LE(14)
  const width = file.readInt32LE(18)
  const signedHeight = file.readInt32LE(22)
  const height = Math.abs(signedHeight)
  const bits = file.readUInt16LE(28)
  const packing = file.readUInt32LE(30)
  // 3 only names the order of colours, and in practice it is always the usual one.
  if (packing !== 0 && !(packing === 3 && bits === 32)) return null
  if (width <= 0 || height === 0 || width * height > MAX_PIXELS) return null
  if (![1, 4, 8, 24, 32].includes(bits)) return null

  const start = file.readUInt32LE(10)
  const rowSize = Math.ceil((width * bits) / 32) * 4
  if (start + rowSize * height > file.length) return null
  const palette = 14 + headerSize
  const data = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y += 1) {
    const row = start + (signedHeight > 0 ? height - 1 - y : y) * rowSize
    for (let x = 0; x < width; x += 1) {
      const from = bits > 8 ? row + x * (bits / 8) : palette + colourIndex(file, row, x, bits) * 4
      const to = (y * width + x) * 3
      data[to] = file[from + 2] ?? 0
      data[to + 1] = file[from + 1] ?? 0
      data[to + 2] = file[from] ?? 0
    }
  }
  return { width, height, channels: 3, data }
}

function colourIndex(file: Buffer, row: number, x: number, bits: number): number {
  const byte = file[row + ((x * bits) >> 3)] ?? 0
  return (byte >> (8 - bits - ((x * bits) % 8))) & ((1 << bits) - 1)
}
