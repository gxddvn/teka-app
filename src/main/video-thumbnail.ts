import { nativeImage } from 'electron'

/** Telegram takes thumbnails up to this size. */
const MAX_SIDE = 320
const QUALITY = 80

/** The picture macOS shows for a video in Finder; null when it cannot make one. */
export async function makeVideoThumbnail(videoPath: string): Promise<Uint8Array | null> {
  try {
    const size = { width: MAX_SIDE, height: MAX_SIDE }
    const image = await nativeImage.createThumbnailFromPath(videoPath, size)
    return image.isEmpty() ? null : image.toJPEG(QUALITY)
  } catch {
    return null
  }
}
