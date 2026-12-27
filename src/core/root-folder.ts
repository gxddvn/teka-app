import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, parse } from 'node:path'
import { isZipName, normalizeName } from './names'
import { isPassedOverInRoot } from './root-items'
import type { FolderContents, FolderProblem, FolderResult } from './types'

/** Checks that the folder exists and can be listed. Changes nothing on disk. */
export async function checkRootFolder(path: string): Promise<FolderResult> {
  let entries: Dirent[]
  try {
    if (!(await stat(path)).isDirectory()) return { ok: false, path, problem: 'not-a-folder' }
    // macOS privacy rules may allow stat() and still refuse to list the folder.
    entries = await readdir(path, { withFileTypes: true })
  } catch (error) {
    return { ok: false, path, problem: toFolderProblem(error) }
  }
  const contents = countContents(entries)
  return { ok: true, path, name: normalizeName(basename(path) || driveName(path)), contents }
}

/** A whole disk has no name of its own in the path: «D:\\» becomes «D:», and «/» stays. */
function driveName(path: string): string {
  return parse(path).root.replace(/(?<=.)[\\/]+$/, '') || path
}

function countContents(entries: Dirent[]): FolderContents {
  const contents: FolderContents = { archives: 0, folders: 0, files: 0 }
  for (const entry of entries) {
    if (isPassedOverInRoot(entry.name)) continue
    if (entry.isDirectory()) contents.folders += 1
    else if (entry.isFile()) contents[isZipName(entry.name) ? 'archives' : 'files'] += 1
  }
  return contents
}

function toFolderProblem(error: unknown): FolderProblem {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'no-access'
}

/** Dates before that are made up by disks that do not keep them. */
const FIRST_REAL_DATE_NS = BigInt(Date.UTC(2001, 0, 1)) * 1_000_000n

/**
 * Tells one folder from another whatever it is called: the number that the disk gave it and the
 * moment it was made. Null when the disk does not know these.
 */
export async function readFolderStamp(path: string): Promise<string | null> {
  try {
    const { ino, birthtimeNs } = await stat(path, { bigint: true })
    return birthtimeNs < FIRST_REAL_DATE_NS ? null : `${ino}:${birthtimeNs}`
  } catch {
    return null
  }
}
