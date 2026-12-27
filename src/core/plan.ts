import { buildSequence } from './sequence'
import type {
  PlannedSource,
  PlannedTopic,
  SkippedFile,
  Source,
  TopicFile,
  UploadPlan,
} from './types'
import { skipReason, type UploadRules } from './upload-rules'

/**
 * Decides what is sent, in which order, and what is skipped and why.
 * `gaps` are names of sources with something that cannot be read at all.
 */
export function buildPlan(
  sources: Source[],
  rules: UploadRules,
  gaps: ReadonlySet<string> = new Set(),
): UploadPlan {
  const plan: UploadPlan = { sources: [], skipped: [] }
  let nextId = 0

  for (const { topics, ...source } of sources) {
    const planned: PlannedSource = { ...source, topics: [], hasGaps: gaps.has(source.name) }
    for (const { name, title, files } of topics) {
      const accepted: TopicFile[] = []
      const skipped: SkippedFile[] = []
      for (const file of files) {
        const reason = skipReason(file.size, rules)
        if (reason === null) accepted.push(file)
        else skipped.push({ topic: title, file, reason })
      }
      plan.skipped.push(...skipped)
      // An empty file has nothing to lose, but the bytes of a big one are only here.
      if (skipped.some(({ reason }) => reason === 'too-big')) planned.hasGaps = true
      // A topic without a single file would only be an empty line in the group.
      if (accepted.length > 0) {
        planned.topics.push({ id: nextId++, name, title, ...planTopic(accepted, rules) })
      }
    }
    if (planned.topics.length > 0) plan.sources.push(planned)
  }
  return plan
}

function planTopic(
  files: TopicFile[],
  rules: UploadRules,
): Omit<PlannedTopic, 'id' | 'name' | 'title'> {
  return {
    messages: buildSequence(files, rules),
    fileCount: files.length,
    size: files.reduce((total, file) => total + file.size, 0),
  }
}

export function plannedTopics({ sources }: UploadPlan): PlannedTopic[] {
  return sources.flatMap(({ topics }) => topics)
}

export function filesOf({ messages }: PlannedTopic): TopicFile[] {
  return messages.flatMap((message) => (message.kind === 'file' ? [message.file] : []))
}
