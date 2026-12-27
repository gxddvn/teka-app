import { readdir } from 'node:fs/promises'
import { basename } from 'node:path'
import { isServiceFolder, isSystemJunk, normalizeName } from './names'
import { filesOf } from './plan'
import type { SourceOutcome, UploadPlan } from './types'

/** Folders and files right in the root that the app would take. Empty when it cannot be read. */
export async function listRoot(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  return entries
    .filter(({ name }) => !isSystemJunk(name) && !isServiceFolder(name))
    .filter((entry) => entry.isDirectory() || entry.isFile())
    .map(({ name }) => name)
}

/**
 * What the owner has put into the root since the plan was made. The plan knows nothing about it, and
 * without a word the report would say that everything is in Telegram. `before` is the root as it was.
 */
export async function findNewcomers(
  root: string,
  before: readonly string[],
  { sources }: UploadPlan,
  outcomes: readonly (SourceOutcome | null)[],
): Promise<string[]> {
  const known = new Set(before)
  // Something else may stand now in the place of what has left for `_done`.
  for (const [index, source] of sources.entries()) {
    if (!outcomes[index]?.moved) continue
    if (source.kind !== 'loose') known.delete(basename(source.diskPath))
    else for (const { diskPath } of source.topics.flatMap(filesOf)) known.delete(basename(diskPath))
  }
  return (await listRoot(root)).filter((name) => !known.has(name)).map(normalizeName)
}
