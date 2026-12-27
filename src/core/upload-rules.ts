import type { FileType, SkipReason } from './types'

/** What Telegram accepts and how files are sent. The logic reads these values and never repeats them. */
export interface UploadRules {
  /** A bigger file goes in pieces. */
  maxFileSize: number
  /**
   * The size of a piece. The same with and without Premium, so a subscription that comes or ends in
   * the middle does not change how a file is cut.
   */
  partSize: number
  /** Lower-case extensions without the dot. Sent as a preview plus the original file. */
  photoExtensions: ReadonlySet<string>
  /** Sent as one message with a player. */
  videoExtensions: ReadonlySet<string>
}

const MEGABYTE = 1024 * 1024
const STANDARD_SIZE = 2000 * MEGABYTE
const PREMIUM_SIZE = 4000 * MEGABYTE

export function uploadRules(account: { premium: boolean } = { premium: false }): UploadRules {
  return {
    maxFileSize: account.premium ? PREMIUM_SIZE : STANDARD_SIZE,
    partSize: STANDARD_SIZE,
    // Everything here can be read by the macOS image tools that will make the preview.
    photoExtensions: new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'tif', 'tiff', 'bmp']),
    videoExtensions: new Set(['mp4', 'mov']),
  }
}

export function fileType(
  { name, size }: { name: string; size: number },
  rules: UploadRules,
): FileType {
  if (size > rules.maxFileSize) return 'split'
  const dot = name.lastIndexOf('.')
  // «.jpg» is a hidden file without an extension, not a photo.
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (rules.photoExtensions.has(extension)) return 'photo'
  if (rules.videoExtensions.has(extension)) return 'video'
  return 'other'
}

export function skipReason(size: number): SkipReason | null {
  return size === 0 ? 'empty' : null
}
