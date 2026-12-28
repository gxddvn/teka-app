import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'

export interface FolderItem {
  name: string
  /** `other` is a link, a pipe or a device: nothing that the app would take. */
  kind: 'folder' | 'file' | 'other'
}

/** Enough to keep the disk busy without holding thousands of open requests. */
export const PARALLEL_READS = 32

/**
 * Names and kinds of everything in the folder. On Windows the listing alone cannot be trusted: a
 * folder or a file kept by OneDrive looks there like a link, so every link gets a closer look.
 */
export async function listFolder(path: string): Promise<FolderItem[]> {
  const entries = await readdir(path, { withFileTypes: true })
  const items = entries.map((entry): FolderItem => ({ name: entry.name, kind: kindOf(entry) }))
  const links = items.filter((_, index) => entries[index]?.isSymbolicLink())
  for (let from = 0; from < links.length; from += PARALLEL_READS) {
    const batch = links.slice(from, from + PARALLEL_READS)
    await Promise.all(
      batch.map(async (item) => {
        // What has just disappeared stays a link: there is nothing to take any more.
        item.kind = await lstat(join(path, item.name)).then(kindOf, () => 'other' as const)
      }),
    )
  }
  return items
}

function kindOf(item: { isDirectory: () => boolean; isFile: () => boolean }): FolderItem['kind'] {
  return item.isDirectory() ? 'folder' : item.isFile() ? 'file' : 'other'
}
