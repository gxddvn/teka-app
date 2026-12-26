import { nativeImage } from 'electron'

/** Telegram takes thumbnails up to this size. */
const MAX_SIDE = 320
const QUALITY = 80

/** The picture macOS shows for a video in Finder; null when it cannot make one. */
export async function makeVideoThumbnail(videoPath: string): Promise<Uint8Array | null> {
  try {
    const box = { width: MAX_SIDE, height: MAX_SIDE }
    const thumbnail = await nativeImage.createThumbnailFromPath(videoPath, box)
    // The system reports the size of the box, while the picture has its own; PNG tells the truth.
    const picture = nativeImage.createFromBuffer(thumbnail.toPNG())
    if (picture.isEmpty()) return null
    const { width, height } = picture.getSize()
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
    return picture
      .resize({ width: Math.round(width * scale), height: Math.round(height * scale) })
      .toJPEG(QUALITY)
  } catch {
    return null
  }
}
