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
  const files = topics.flatMap(filesOf)
  const known = files.filter((file) => sent.has(file))
  const inCloud = files.filter((file) => file.isInCloud && !sent.has(file))
  return {
    sources: summarizeSources(plan.sources, sent),
    fileCount: topics.reduce((sum, topic) => sum + topic.fileCount, 0),
    size: topics.reduce((sum, topic) => sum + topic.size, 0),
    sentFiles: known.length,
    sentSize: sizeOf(known),
    changed,
    missing,
    inCloud: { files: inCloud.length, bytes: sizeOf(inCloud) },
    split: topics.flatMap(({ title, messages }) =>
      messages.flatMap((message) => {
        if (message.kind !== 'file' || message.type !== 'split') return []
        if (sent.has(message.file)) return []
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

function sizeOf(files: readonly { size: number }[]): number {
  return files.reduce((sum, { size }) => sum + size, 0)
}

export function summarizeSources(
  sources: PlannedSource[],
  sent: ReadonlySet<TopicFile>,
): SourceSummary[] {
  return sources.map(({ kind, name, hasGaps, topics }) => ({
    kind,
    name,
    hasGaps,
    topics: topics.map((topic) => {
      const { id, title, fileCount, size } = topic
      const sentFiles = filesOf(topic).filter((file) => sent.has(file)).length
      return { id, title, fileCount, size, sentFiles }
    }),
  }))
}

/** The first files of a topic in the order in which they are sent. */
export function topicContents(
  topic: PlannedTopic,
  limit: number,
  sent: ReadonlySet<TopicFile>,
): TopicContents {
  const files = filesOf(topic)
  return {
    files: files.slice(0, limit).map((file) => {
      const { folder, name, size } = file
      return { folder, name, size, isSent: sent.has(file) }
    }),
    total: files.length,
  }
}
