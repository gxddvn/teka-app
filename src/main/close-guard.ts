import { setTimeout as sleep } from 'node:timers/promises'

const STOP_TIMEOUT_MS = 5000

export interface CloseGuardDeps {
  /** Nothing goes on and there is nothing to clear up. */
  isIdle: () => boolean
  isMoving: () => boolean
  /** Asks the owner; true when the window may be closed. */
  confirm: () => Promise<boolean>
  stop: () => Promise<void>
  quit: () => void
  stopTimeoutMs?: number
}

/**
 * Does not let the window close silently while files are being sent. Anything else is stopped
 * and cleared up without a question.
 */
export class CloseGuard {
  private isQuitting = false
  private isAsking = false

  constructor(private readonly deps: CloseGuardDeps) {}

  /** Quitting closes the window too, so it has to be continued after the answer. */
  beforeQuit(): void {
    this.isQuitting = true
  }

  async onClose(event: { preventDefault(): void }, window: { destroy(): void }): Promise<void> {
    if (this.deps.isIdle()) return
    event.preventDefault()
    const { isQuitting } = this
    this.isQuitting = false
    if (this.isAsking) return
    this.isAsking = true
    try {
      if (this.deps.isMoving() && !(await this.deps.confirm())) return
      // Whatever it is busy with, the owner has said to close.
      await Promise.race([this.deps.stop(), sleep(this.deps.stopTimeoutMs ?? STOP_TIMEOUT_MS)])
    } finally {
      this.isAsking = false
    }
    window.destroy()
    if (isQuitting) this.deps.quit()
  }
}
