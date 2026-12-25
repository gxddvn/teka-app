/** Holds everyone who wants to pass while it is closed. */
export class Gate {
  private opening: PromiseWithResolvers<undefined> | null = null

  close(): void {
    this.opening ??= Promise.withResolvers<undefined>()
  }

  open(): void {
    this.opening?.resolve(undefined)
    this.opening = null
  }

  async pass(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    if (!this.opening) return
    const { promise, reject } = this.opening
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    try {
      await promise
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
}
