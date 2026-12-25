export interface CloseGuardDeps {
  isBusy: () => boolean
  /** Asks the owner; true when the window may be closed. */
  confirm: () => Promise<boolean>
  stop: () => Promise<void>
  quit: () => void
}

/** Does not let the window close silently while files are being sent. */
export class CloseGuard {
  private isQuitting = false
  private isAsking = false

  constructor(private readonly deps: CloseGuardDeps) {}

  /** Quitting closes the window too, so it has to be continued after the answer. */
  beforeQuit(): void {
    this.isQuitting = true
  }

  async onClose(event: { preventDefault(): void }, window: { destroy(): void }): Promise<void> {
    if (!this.deps.isBusy()) return
    event.preventDefault()
    const { isQuitting } = this
    this.isQuitting = false
    if (this.isAsking) return
    this.isAsking = true
    try {
      if (!(await this.deps.confirm())) return
      await this.deps.stop()
    } finally {
      this.isAsking = false
    }
    window.destroy()
    if (isQuitting) this.deps.quit()
  }
}
