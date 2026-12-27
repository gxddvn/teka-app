import type { UploadPhase } from '../core/file-loader'
import type { UploadProgress, UploadReport } from '../core/types'

/** Writes down how fast Telegram takes files. Only numbers: no names, folders or chats. */
export class UploadPace {
  private readonly startedAt: number
  private messages = 0
  private lastWait: UploadProgress['wait'] = null
  private readonly phases: Record<UploadPhase, number> = { preview: 0, upload: 0, gap: 0, send: 0 }

  constructor(
    private readonly log: (line: string) => void,
    private readonly now: () => number = Date.now,
  ) {
    this.startedAt = now()
  }

  countMessage(): void {
    this.messages += 1
  }

  /** Files go to the server while messages wait, so together it is more than the whole time. */
  countPhase(phase: UploadPhase, ms: number): void {
    this.phases[phase] += ms
  }

  note(progress: UploadProgress): void {
    const { wait } = progress
    if (wait && wait !== this.lastWait) {
      const seconds = wait.until === null ? '?' : Math.round((wait.until - this.now()) / 1000)
      this.log(`Upload: ${wait.reason} wait of ${String(seconds)} s after ${this.passed(progress)}`)
    }
    this.lastWait = wait
  }

  finish(progress: UploadProgress, { sentFiles }: UploadReport): void {
    this.log(`Upload: finished, sent ${String(sentFiles)} files, ${this.passed(progress)}`)
    const phases = Object.entries(this.phases).map(
      ([phase, ms]) => `${phase} ${String(Math.round(ms / 1000))} s`,
    )
    this.log(`Upload: time went to ${phases.join(', ')}`)
  }

  private passed({ done: { files, bytes } }: UploadProgress): string {
    const seconds = Math.round((this.now() - this.startedAt) / 1000)
    return `${String(seconds)} s, ${String(this.messages)} messages, ${String(files)} files, ${String(bytes)} bytes`
  }
}
