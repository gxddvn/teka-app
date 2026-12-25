import type { UploadProgress, UploadReport } from '../core/types'

/** Writes down how fast Telegram takes files. Only numbers: no names, folders or chats. */
export class UploadPace {
  private readonly startedAt: number
  private messages = 0
  private lastWait: UploadProgress['wait'] = null

  constructor(
    private readonly log: (line: string) => void,
    private readonly now: () => number = Date.now,
  ) {
    this.startedAt = now()
  }

  countMessage(): void {
    this.messages += 1
  }

  note(progress: UploadProgress): void {
    const { wait } = progress
    if (wait && wait !== this.lastWait) {
      const seconds = wait.until === null ? '?' : Math.round((wait.until - this.now()) / 1000)
      this.log(`Upload: ${wait.reason} wait of ${String(seconds)} s after ${this.passed(progress)}`)
    }
    this.lastWait = wait
  }

  finish(progress: UploadProgress, report: UploadReport | null): void {
    const sent = String(report?.sentFiles ?? 0)
    this.log(`Upload: finished, sent ${sent} files, ${this.passed(progress)}`)
  }

  private passed({ filesDone, bytesDone }: UploadProgress): string {
    const seconds = Math.round((this.now() - this.startedAt) / 1000)
    return `${String(seconds)} s, ${String(this.messages)} messages, ${String(filesDone)} files, ${String(bytesDone)} bytes`
  }
}
