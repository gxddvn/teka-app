import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { isServiceFolder, isSystemJunk, isZipName, normalizeName } from './names'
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
  return { ok: true, path, name: normalizeName(basename(path) || path), contents }
}

function countContents(entries: Dirent[]): FolderContents {
  const contents: FolderContents = { archives: 0, folders: 0, files: 0 }
  for (const entry of entries) {
    if (isSystemJunk(entry.name) || isServiceFolder(entry.name)) continue
    if (entry.isDirectory()) contents.folders += 1
    else if (entry.isFile()) contents[isZipName(entry.name) ? 'archives' : 'files'] += 1
  }
  return contents
}

function toFolderProblem(error: unknown): FolderProblem {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'no-access'
}
