/**
 * Files that macOS shows in a folder though their bytes are only in iCloud (or another cloud disk).
 * Looking at such a file changes nothing, and the first read brings all of it to the Mac.
 */
export interface CloudFiles {
  /** Which of these files are only in the cloud. */
  find: (diskPaths: string[]) => Promise<ReadonlySet<string>>
  /** Resolves when the bytes are on this Mac; throws when the cloud has not given them. */
  download: (diskPath: string, size: number, signal?: AbortSignal) => Promise<void>
}

/** Before macOS 14 iCloud left a small hidden file in place of the real one. */
const PLACEHOLDER = /^\.(.+)\.icloud$/i

/** The name of the file that such a placeholder stands for; null for an ordinary file. */
export function placeholderFor(name: string): string | null {
  return PLACEHOLDER.exec(name)?.[1] ?? null
}
