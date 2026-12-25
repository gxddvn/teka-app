const START = 0xffd8
const APP1 = 0xffe1
const APP13 = 0xffed
const START_OF_SCAN = 0xffda
const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1')
const ORIENTATION_TAG = 0x0112

/**
 * Takes the notes of the camera (EXIF, XMP, Photoshop data) out of a JPEG and tells how the
 * picture has to be turned. Null when it is not a JPEG.
 */
export function stripJpeg(jpeg: Buffer): { jpeg: Buffer; orientation: number } | null {
  if (jpeg.length < 4 || jpeg.readUInt16BE(0) !== START) return null
  const kept = [jpeg.subarray(0, 2)]
  let orientation = 1
  let at = 2
  while (at + 4 <= jpeg.length) {
    const marker = jpeg.readUInt16BE(at)
    if (marker < 0xff00) return null
    if (marker === START_OF_SCAN) break
    const end = at + 2 + jpeg.readUInt16BE(at + 2)
    const segment = jpeg.subarray(at, end)
    if (marker === APP1) orientation = readOrientation(segment.subarray(4)) ?? orientation
    else if (marker !== APP13) kept.push(segment)
    at = end
  }
  kept.push(jpeg.subarray(at))
  return { jpeg: Buffer.concat(kept), orientation }
}

/** Looks through the first list of EXIF tags; the orientation is always there. */
function readOrientation(data: Buffer): number | null {
  if (!data.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)) return null
  const tiff = data.subarray(EXIF_HEADER.length)
  try {
    const isLittle = tiff.toString('latin1', 0, 2) === 'II'
    const uint16 = (at: number) => (isLittle ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
    const uint32 = (at: number) => (isLittle ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at))
    const list = uint32(4)
    for (let index = 0; index < uint16(list); index += 1) {
      const tag = list + 2 + index * 12
      if (uint16(tag) === ORIENTATION_TAG) return uint16(tag + 8)
    }
    return null
  } catch {
    // The notes are cut off; the picture itself may still be fine.
    return null
  }
}
