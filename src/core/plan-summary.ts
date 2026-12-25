import type { FolderPlan } from './plan-folder'
import type { FolderSummary, PlannedTopic, PlanSummary } from './types'
import type { UploadRules } from './upload-rules'

export function summarizePlan({ plan, warnings }: FolderPlan, rules: UploadRules): PlanSummary {
  const total = (pick: (topic: PlannedTopic) => number) =>
    plan.topics.reduce((sum, topic) => sum + pick(topic), 0)

  return {
    topics: plan.topics.map((topic) => ({
      title: topic.title,
      fileCount: topic.fileCount,
      size: topic.size,
      folders: summarizeFolders(topic),
    })),
    fileCount: total((topic) => topic.fileCount),
    size: total((topic) => topic.size),
    messageCount: total((topic) => topic.messageCount),
    skipped: plan.skipped.map(({ topic, file, reason }) => ({
      path: [topic, ...file.folder, file.name],
      size: file.size,
      reason,
    })),
    warnings,
    maxFileSize: rules.maxFileSize,
  }
}

/** A caption opens a folder, and every file until the next caption belongs to it. */
function summarizeFolders({ messages }: PlannedTopic): FolderSummary[] {
  const folders: FolderSummary[] = []
  for (const message of messages) {
    if (message.kind === 'caption') {
      folders.push({ path: message.folder, fileCount: 0, size: 0 })
      continue
    }
    let current = folders.at(-1)
    if (!current) {
      current = { path: [], fileCount: 0, size: 0 }
      folders.push(current)
    }
    current.fileCount += 1
    current.size += message.file.size
  }
  return folders
}
