import { partSizes } from './file-parts'
import { plannedTopics } from './plan'
import type { PlannedMessage, TopicFile, UploadPlan } from './types'

/** Older numbers say little about the network of now. */
const RECENT_MS = 60_000
/** On a smaller file most of the time goes to the answer of the server. */
const TELLING_BYTES = 1_000_000

/** How fast the network takes files. Only the time of uploads counts, without the pauses. */
export class SpeedMeter {
  private samples: { bytes: number; ms: number }[] = []
  private hasTelling = false

  /** `fileSize` tells how much the sample is worth. */
  add(bytes: number, ms: number, fileSize: number): void {
    const isTelling = fileSize >= TELLING_BYTES
    if (bytes <= 0 || ms <= 0 || (this.hasTelling && !isTelling)) return
    if (isTelling && !this.hasTelling) this.samples = []
    this.hasTelling ||= isTelling
    this.samples.push({ bytes, ms })
    let total = this.samples.reduce((sum, sample) => sum + sample.ms, 0)
    while (this.samples.length > 1 && total > RECENT_MS) total -= this.samples.shift()?.ms ?? 0
  }

  /** Null until something has been uploaded. */
  get bytesPerSecond(): number | null {
    const sum = { bytes: 0, ms: 0 }
    for (const { bytes, ms } of this.samples) {
      sum.bytes += bytes
      sum.ms += ms
    }
    return sum.ms > 0 ? (sum.bytes / sum.ms) * 1000 : null
  }
}

export interface EstimateInput {
  plan: UploadPlan
  /** True for a file that had its turn. */
  isPassed: (file: TopicFile) => boolean
  /** How much of a file is on the server already. */
  bytesThere: (file: TopicFile) => number
  bytesPerSecond: number
  /** The least time between two messages, in seconds. */
  messageGap: number
  partSize: number
}

/**
 * About how many seconds are left. The next file is uploaded while the messages of this one wait,
 * so each file takes either the time of its bytes or the time of its messages, whichever is longer.
 */
export function secondsLeft(input: EstimateInput): number {
  const { plan, isPassed, bytesThere, bytesPerSecond, messageGap, partSize } = input
  let seconds = 0
  for (const topic of plannedTopics(plan)) {
    let hasCaption = false
    for (const message of topic.messages) {
      if (message.kind === 'caption') {
        hasCaption = true
        continue
      }
      if (isPassed(message.file)) continue
      const messages = countMessages(message, partSize) + (hasCaption ? 1 : 0)
      hasCaption = false
      const bytes = Math.max(0, message.file.size - bytesThere(message.file))
      seconds += Math.max(bytes / bytesPerSecond, messages * messageGap)
    }
  }
  return seconds
}

type FileMessage = Extract<PlannedMessage, { kind: 'file' }>

function countMessages({ file, type }: FileMessage, partSize: number): number {
  if (type === 'photo') return 2
  // The pieces go under a note.
  return type === 'split' ? partSizes(file.size, partSize).length + 1 : 1
}
