import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { filesOf } from './plan'
import { sourceId } from './sources'
import type { PlannedSource, TopicFile, UploadPlan } from './types'
import type { KnownFile, KnownSource, KnownUpload } from './upload-journal'

export interface PlanComparison {
  /** Files that are in Telegram already. */
  sent: Set<TopicFile>
  /** Something will be sent that was not in the plan the owner has agreed to. */
  hasNews: boolean
  /** Files that have changed since they were sent, so they go once more. */
  changed: string[][]
}

/** Finds out what an earlier upload has done of this plan. */
export function comparePlan(known: KnownUpload, sources: readonly PlannedSource[]): PlanComparison {
  const sent = new Set<TopicFile>()
  const changed: string[][] = []
  let hasNews = false
  for (const source of sources) {
    const id = sourceId(source)
    for (const topic of source.topics) {
      for (const file of filesOf(topic)) {
        const same = known.find(id, file)
        if (same && isDone(same)) {
          sent.add(file)
          continue
        }
        if (!same?.isPlanned) hasNews = true
        if (known.versions(id, file.place).some((old) => old !== same && hasTraces(old))) {
          changed.push([topic.title, ...file.folder, file.name])
        }
      }
    }
  }
  return { sent, hasNews, changed }
}

/**
 * What the owner has agreed to send and what is not on the disk any more. A source that is gone as
 * a whole is named once. What is still there, but cannot be read, comes with the plan itself.
 */
export async function findMissing(
  root: string,
  known: KnownUpload,
  plan: UploadPlan,
): Promise<string[][]> {
  const missing: string[][] = []
  const skipped = new Set(plan.skipped.map(({ file }) => file.place))
  for (const source of known.sources) {
    const waiting = source.files.filter((file) => file.isPlanned && !isDone(file))
    if (waiting.length === 0) continue
    const base = source.kind === 'loose' ? root : join(root, source.name)
    if (source.kind !== 'loose' && !(await exists(base))) {
      missing.push([source.name])
      continue
    }
    const now = plan.sources.find((item) => known.isSame(sourceId(item), source))
    // For a whole archive that cannot be opened there is a warning already.
    if (!now && source.kind === 'archive') continue
    const places = new Set(now?.topics.flatMap(filesOf).map(({ place }) => place))
    for (const { place } of waiting) {
      if (places.has(place) || skipped.has(place)) continue
      if (source.kind !== 'archive' && (await exists(join(base, place)))) continue
      missing.push([...(source.kind === 'loose' ? [] : [source.name]), ...place.split('/')])
    }
  }
  return missing
}

function isDone({ messages }: KnownFile): boolean {
  return messages.main?.status === 'done'
}

/** Something of this version is in the topic, though maybe not all of it. */
function hasTraces(file: KnownFile): boolean {
  return isDone(file) || file.pieces.some(({ size, status }) => size > 0 && status === 'done')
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
