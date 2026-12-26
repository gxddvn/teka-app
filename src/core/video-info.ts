import { open, type FileHandle } from 'node:fs/promises'
import type { VideoInfo } from './telegram'

/** One block of an MP4 or MOV file. `start` and `end` limit its content, without the header. */
interface Box {
  type: string
  start: number
  end: number
}

const FIXED_16_16 = 65_536

/**
 * Reads the size and the length of a video from its index. Null when there is nothing to play:
 * the file is damaged, has only sound, or is not an MP4 or MOV at all.
 */
export async function readVideoInfo(diskPath: string): Promise<VideoInfo | null> {
  const file = await open(diskPath, 'r')
  try {
    const { size } = await file.stat()
    const top = await listBoxes(file, 0, size)
    const index = top.findIndex(({ type }) => type === 'moov')
    const moov = top[index]
    if (!moov) return null
    const parts = await listBoxes(file, moov.start, moov.end)

    const duration = await readDuration(file, find(parts, 'mvhd'))
    for (const track of parts.filter(({ type }) => type === 'trak')) {
      const picture = await readPictureSize(file, track)
      if (!picture || duration === null) continue
      const data = top.findIndex(({ type }) => type === 'mdat')
      return { ...picture, duration, canStream: data === -1 || index < data }
    }
    return null
  } catch (error) {
    // Reading past the end means a damaged index; a problem with the disk is somebody else's job.
    if (error instanceof RangeError) return null
    throw error
  } finally {
    await file.close()
  }
}

async function listBoxes(file: FileHandle, from: number, to: number): Promise<Box[]> {
  const boxes: Box[] = []
  for (let at = from; at + 8 <= to;) {
    const head = await readBytes(file, at, 8)
    const type = head.toString('latin1', 4, 8)
    let size = head.readUInt32BE(0)
    let headSize = 8
    if (size === 1) {
      // Too big for 32 bits: the real size follows.
      size = Number((await readBytes(file, at + 8, 8)).readBigUInt64BE(0))
      headSize = 16
    } else if (size === 0) {
      size = to - at
    }
    if (size < headSize) break
    boxes.push({ type, start: at + headSize, end: Math.min(at + size, to) })
    at += size
  }
  return boxes
}

/** Seconds; null when the movie has no length. */
async function readDuration(file: FileHandle, mvhd: Box | undefined): Promise<number | null> {
  if (!mvhd) return null
  const data = await readBytes(file, mvhd.start, Math.min(32, mvhd.end - mvhd.start))
  const isLong = data.readUInt8(0) === 1
  const scale = data.readUInt32BE(isLong ? 20 : 12)
  const length = isLong ? Number(data.readBigUInt64BE(24)) : data.readUInt32BE(16)
  return scale > 0 ? length / scale : null
}

/** Null for a track without a picture. */
async function readPictureSize(
  file: FileHandle,
  track: Box,
): Promise<{ width: number; height: number } | null> {
  const parts = await listBoxes(file, track.start, track.end)
  const tkhd = find(parts, 'tkhd')
  const media = find(parts, 'mdia')
  if (!tkhd || !media) return null
  const handler = find(await listBoxes(file, media.start, media.end), 'hdlr')
  if (!handler) return null
  const kind = (await readBytes(file, handler.start + 8, 4)).toString('latin1')
  if (kind !== 'vide') return null

  const data = await readBytes(file, tkhd.start, tkhd.end - tkhd.start)
  // The matrix and the size are at the very end of the block in both of its versions.
  const matrix = data.length - 44
  const width = Math.round(data.readUInt32BE(data.length - 8) / FIXED_16_16)
  const height = Math.round(data.readUInt32BE(data.length - 4) / FIXED_16_16)
  if (width === 0 || height === 0) return null
  // A phone held upright records a lying picture and says to turn it by 90°.
  const isTurned = data.readInt32BE(matrix) === 0 && data.readInt32BE(matrix + 4) !== 0
  return isTurned ? { width: height, height: width } : { width, height }
}

function find(boxes: Box[], type: string): Box | undefined {
  return boxes.find((box) => box.type === type)
}

async function readBytes(file: FileHandle, at: number, length: number): Promise<Buffer> {
  const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, at)
  if (bytesRead < length) throw new RangeError('The video ends too early')
  return buffer
}
