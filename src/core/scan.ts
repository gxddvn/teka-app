import { constants, type Dirent } from 'node:fs'
import { access, lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { compareNames, isServiceFolder, isSystemJunk, isZipName, normalizeName } from './names'
import type { ScannedFile, ScanResult, WarningReason } from './types'

/** Enough to keep the disk busy without holding thousands of open requests. */
const PARALLEL_READS = 32

/**
 * Lists every file under the root with its size. Reads only, never follows links.
 * An unreadable item becomes a warning and the walk goes on; an unreadable root throws.
 */
export async function scanFolder(root: string, signal?: AbortSignal): Promise<ScanResult> {
  return scan(root, [], signal)
}

/** Lists one folder of the root by the same rules as the whole root. */
export async function scanSubfolder(diskPath: string, name: string): Promise<ScanResult> {
  return scan(diskPath, [name])
}

async function scan(start: string, startPath: string[], signal?: AbortSignal): Promise<ScanResult> {
  const result: ScanResult = { files: [], archives: [], warnings: [] }

  const warn = (path: string[], reason: WarningReason) => result.warnings.push({ path, reason })

  async function walk(diskPath: string, path: string[], entries: Dirent[]): Promise<void> {
    signal?.throwIfAborted()
    const isRoot = path.length === 0
    const items = entries
      .map((entry) => ({ entry, name: normalizeName(entry.name) }))
      .filter(({ name }) => !isSystemJunk(name) && !(isRoot && isServiceFolder(name)))
      .sort((a, b) => compareNames(a.name, b.name) || compareNames(a.entry.name, b.entry.name))

    const files = items.filter(({ entry }) => !entry.isDirectory())
    for (let from = 0; from < files.length; from += PARALLEL_READS) {
      signal?.throwIfAborted()
      const batch = files.slice(from, from + PARALLEL_READS).map(({ entry, name }) => ({
        path: [...path, name],
        diskPath: join(diskPath, entry.name),
      }))
      const checked = await Promise.all(batch.map(checkFile))
      for (const [index, item] of batch.entries()) {
        const outcome = checked[index]
        if (typeof outcome === 'string') warn(item.path, outcome)
        else if (outcome && isRoot && isZipName(outcome.diskPath)) result.archives.push(outcome)
        else if (outcome) result.files.push(outcome)
      }
    }

    for (const { entry, name } of items) {
      if (!entry.isDirectory()) continue
      const folder = { path: [...path, name], diskPath: join(diskPath, entry.name) }
      let children: Dirent[]
      try {
        children = await readdir(folder.diskPath, { withFileTypes: true })
      } catch (error) {
        warn(folder.path, toReason(error))
        continue
      }
      await walk(folder.diskPath, folder.path, children)
    }
  }

  await walk(start, startPath, await readdir(start, { withFileTypes: true }))
  return result
}

async function checkFile(
  item: Pick<ScannedFile, 'path' | 'diskPath'>,
): Promise<ScannedFile | WarningReason> {
  try {
    const stats = await lstat(item.diskPath)
    if (stats.isSymbolicLink()) return 'link'
    if (!stats.isFile()) return 'not-a-file'
    await access(item.diskPath, constants.R_OK)
    return { ...item, size: stats.size, modifiedAt: stats.mtimeMs }
  } catch (error) {
    return toReason(error)
  }
}

function toReason(error: unknown): WarningReason {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'EACCES' || code === 'EPERM' ? 'no-access' : 'unreadable'
}
