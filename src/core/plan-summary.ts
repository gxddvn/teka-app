import { isGap } from './done-folder'
import { countParts } from './file-parts'
import { filesOf, plannedTopics } from './plan'
import type {
  PlannedSource,
  PlannedTopic,
  PlanSummary,
  ScanWarning,
  SourceSummary,
  TopicContents,
  TopicFile,
  UploadPlan,
} from './types'
import type { UploadRules } from './upload-rules'

export function summarizePlan(
  plan: UploadPlan,
  warnings: ScanWarning[],
  rules: UploadRules,
  {
    sent = new Set(),
    changed = [],
    missing = [],
  }: { sent?: ReadonlySet<TopicFile>; changed?: string[][]; missing?: string[][] } = {},
): PlanSummary {
  const topics = plannedTopics(plan)
  return {
    sources: summarizeSources(plan.sources),
    fileCount: topics.reduce((sum, topic) => sum + topic.fileCount, 0),
    size: topics.reduce((sum, topic) => sum + topic.size, 0),
    sentFiles: topics.flatMap(filesOf).filter((file) => sent.has(file)).length,
    changed,
    missing,
    split: topics.flatMap(({ title, messages }) =>
      messages.flatMap((message) => {
        if (message.kind !== 'file' || message.type !== 'split') return []
        const { folder, name, size } = message.file
        const parts = countParts(size, rules.partSize)
        return [{ path: [title, ...folder, name], size, parts }]
      }),
    ),
    skipped: plan.skipped.map(({ topic, file, reason }) => ({
      path: [topic, ...file.folder, file.name],
      size: file.size,
      reason,
    })),
    warnings,
    leavesBehind: warnings.some(({ reason }) => isGap(reason)),
    maxFileSize: rules.maxFileSize,
  }
}

export function summarizeSources(sources: PlannedSource[]): SourceSummary[] {
  return sources.map(({ kind, name, hasGaps, topics }) => ({
    kind,
    name,
    hasGaps,
    topics: topics.map(({ id, title, fileCount, size }) => ({ id, title, fileCount, size })),
  }))
}

/** The first files of a topic in the order in which they are sent. */
export function topicContents(topic: PlannedTopic, limit: number): TopicContents {
  const files = filesOf(topic)
  return {
    files: files.slice(0, limit).map(({ folder, name, size }) => ({ folder, name, size })),
    total: files.length,
  }
}
