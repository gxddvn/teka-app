import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { filesOf } from './plan'
import { sourceId } from './sources'
import type { PlannedSource, TopicFile } from './types'
import type { KnownSource, KnownUpload } from './upload-journal'

export interface PlanComparison {
  /** Files that are in Telegram already. */
  sent: Set<TopicFile>
  /** Something will be sent that was not in the plan the owner has agreed to. */
  hasNews: boolean
}

/** Finds out what an earlier upload has done of this plan. */
export function comparePlan(known: KnownUpload, sources: readonly PlannedSource[]): PlanComparison {
  const sent = new Set<TopicFile>()
  let hasNews = false
  for (const source of sources) {
    const id = sourceId(source)
    for (const file of source.topics.flatMap(filesOf)) {
      const same = known.find(id, file)
      if (same?.messages.main?.status === 'done') sent.add(file)
      else if (!same?.isPlanned) hasNews = true
    }
  }
  return { sent, hasNews }
}

/**
 * True when nothing of the source is in the root any more. Throws when the root itself cannot be
 * reached: a disk that was unplugged takes nothing away for good.
 */
export async function isGone(root: string, source: KnownSource): Promise<boolean> {
  const places = source.kind === 'loose' ? source.files.map(({ place }) => place) : [source.name]
  for (const place of places) if (await exists(join(root, place))) return false
  await lstat(root)
  return true
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
