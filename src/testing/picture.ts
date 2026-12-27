const HEADER_SIZE = 54
const COLOURS = { R: [255, 0, 0], G: [0, 255, 0], B: [0, 0, 255], W: [255, 255, 255] } as const
type Colour = keyof typeof COLOURS

/** A BMP with a colour in every quarter, «RG/BW», to see how a picture was turned. */
export function quartersBmp(width: number, height: number): Buffer {
  const row = Math.ceil((width * 3) / 4) * 4
  const bmp = Buffer.alloc(HEADER_SIZE + row * height)
  bmp.write('BM')
  bmp.writeUInt32LE(bmp.length, 2)
  bmp.writeUInt32LE(HEADER_SIZE, 10)
  bmp.writeUInt32LE(40, 14)
  bmp.writeInt32LE(width, 18)
  bmp.writeInt32LE(height, 22)
  bmp.writeUInt16LE(1, 26)
  bmp.writeUInt16LE(24, 28)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [left, right] = y < height / 2 ? (['R', 'G'] as const) : (['B', 'W'] as const)
      const [red, green, blue] = COLOURS[x < width / 2 ? left : right]
      bmp.set([blue, green, red], HEADER_SIZE + (height - 1 - y) * row + x * 3)
    }
  }
  return bmp
}

/** The size of a BMP and the colours of its quarters, for example «200x400 BR/WG». */
export function describeQuarters(bmp: Buffer): string {
  const width = bmp.readInt32LE(18)
  const signedHeight = bmp.readInt32LE(22)
  const height = Math.abs(signedHeight)
  const pixel = bmp.readUInt16LE(28) / 8
  const row = Math.ceil((width * pixel) / 4) * 4
  const colourAt = (x: number, y: number): Colour => {
    const line = signedHeight > 0 ? height - 1 - y : y
    const at = bmp.readUInt32LE(10) + line * row + x * pixel
    const [blue = 0, green = 0, red = 0] = bmp.subarray(at, at + 3)
    if (red > 128 && green > 128) return 'W'
    if (red > 128) return 'R'
    return green > blue ? 'G' : 'B'
  }
  const [left, top] = [width >> 2, height >> 2]
  const [right, bottom] = [width - 1 - left, height - 1 - top]
  const quarters = `${colourAt(left, top)}${colourAt(right, top)}/${colourAt(left, bottom)}${colourAt(right, bottom)}`
  return `${String(width)}x${String(height)} ${quarters}`
}

/** Adds the note of a camera about how the picture has to be turned. */
export function withOrientation(jpeg: Buffer, orientation: number, littleEndian = false): Buffer {
  const tiff = Buffer.alloc(26)
  const uint16 = (value: number, at: number) =>
    littleEndian ? tiff.writeUInt16LE(value, at) : tiff.writeUInt16BE(value, at)
  const uint32 = (value: number, at: number) =>
    littleEndian ? tiff.writeUInt32LE(value, at) : tiff.writeUInt32BE(value, at)
  tiff.write(littleEndian ? 'II' : 'MM')
  uint16(42, 2)
  uint32(8, 4)
  uint16(1, 8)
  uint16(0x0112, 10)
  uint16(3, 12)
  uint32(1, 14)
  uint16(orientation, 18)
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const head = Buffer.from([0xff, 0xe1, 0, body.length + 2])
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)])
}
