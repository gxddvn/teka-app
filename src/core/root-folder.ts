import { opendir, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import type { FolderProblem, FolderResult } from './types'

/** Checks that the folder exists and can be listed. Changes nothing on disk. */
export async function checkRootFolder(path: string): Promise<FolderResult> {
  try {
    if (!(await stat(path)).isDirectory()) return { ok: false, path, problem: 'not-a-folder' }
    // macOS privacy rules may allow stat() and still refuse to list the folder.
    const dir = await opendir(path)
    await dir.close()
  } catch (error) {
    return { ok: false, path, problem: toFolderProblem(error) }
  }
  return { ok: true, path, name: (basename(path) || path).normalize('NFC') }
}

function toFolderProblem(error: unknown): FolderProblem {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'no-access'
}
