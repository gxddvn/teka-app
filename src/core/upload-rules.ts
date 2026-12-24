import type { FileType, SkipReason } from './types'

/** What Telegram accepts and how files are sent. The logic reads these values and never repeats them. */
export interface UploadRules {
  maxFileSize: number
  /** Lower-case extensions without the dot. Sent as a preview plus the original file. */
  photoExtensions: ReadonlySet<string>
  /** Sent as one message with a player. */
  videoExtensions: ReadonlySet<string>
}

const MEGABYTE = 1024 * 1024
const MAX_FILE_SIZE = { standard: 2000 * MEGABYTE, premium: 4000 * MEGABYTE }

export function uploadRules(account: { premium: boolean } = { premium: false }): UploadRules {
  return {
    maxFileSize: account.premium ? MAX_FILE_SIZE.premium : MAX_FILE_SIZE.standard,
    // Everything here can be read by the macOS image tools that will make the preview.
    photoExtensions: new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'tif', 'tiff', 'bmp']),
    videoExtensions: new Set(['mp4', 'mov']),
  }
}

export function fileType(name: string, rules: UploadRules): FileType {
  const dot = name.lastIndexOf('.')
  // «.jpg» is a hidden file without an extension, not a photo.
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (rules.photoExtensions.has(extension)) return 'photo'
  if (rules.videoExtensions.has(extension)) return 'video'
  return 'other'
}

export function skipReason(size: number, rules: UploadRules): SkipReason | null {
  if (size === 0) return 'empty'
  return size > rules.maxFileSize ? 'too-big' : null
}

export function messagesPerFile(type: FileType): number {
  return type === 'photo' ? 2 : 1
}
