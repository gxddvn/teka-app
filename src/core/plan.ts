import { buildSequence } from './sequence'
import type { PlannedTopic, SkippedFile, Topic, TopicFile, UploadPlan } from './types'
import { messagesPerFile, skipReason, type UploadRules } from './upload-rules'

/** Decides what is sent, in which order, and what is skipped and why. */
export function buildPlan(topics: Topic[], rules: UploadRules): UploadPlan {
  const plan: UploadPlan = { topics: [], skipped: [] }

  for (const topic of topics) {
    const accepted: TopicFile[] = []
    const skipped: SkippedFile[] = []
    for (const file of topic.files) {
      const reason = skipReason(file.size, rules)
      if (reason === null) accepted.push(file)
      else skipped.push({ topic: topic.title, file, reason })
    }
    plan.skipped.push(...skipped)
    // A topic without a single file would only be an empty line in the group.
    if (accepted.length > 0) plan.topics.push(planTopic(topic.title, accepted, rules))
  }
  return plan
}

function planTopic(title: string, files: TopicFile[], rules: UploadRules): PlannedTopic {
  const messages = buildSequence(files, rules)
  return {
    title,
    messages,
    fileCount: files.length,
    size: files.reduce((total, file) => total + file.size, 0),
    messageCount: messages.reduce(
      (total, message) => total + (message.kind === 'file' ? messagesPerFile(message.type) : 1),
      0,
    ),
  }
}
