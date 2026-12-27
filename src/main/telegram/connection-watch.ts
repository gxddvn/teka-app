import type { TelegramClient } from '@mtcute/node'

/** Short breaks are normal: the library connects again by itself. */
const LOST_AFTER_MS = 10_000

/**
 * Knows whether Telegram can be reached. The library keeps requests silently until the network
 * is back, however long that takes, so nobody would learn that there is no connection.
 */
export class ConnectionWatch {
  private timer: NodeJS.Timeout | null = null
  private lost = false
  private readonly listeners = new Set<(isLost: boolean) => void>()

  constructor(client: Pick<TelegramClient, 'onConnectionState'>) {
    client.onConnectionState.add((state) => {
      if (state === 'connected' || state === 'updating') this.up()
      else this.down()
    })
  }

  get isLost(): boolean {
    return this.lost
  }

  /** Called on every change. Returns the function that ends it. */
  subscribe(listener: (isLost: boolean) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private down(): void {
    if (this.lost || this.timer) return
    this.timer = setTimeout(() => this.change(true), LOST_AFTER_MS)
    this.timer.unref()
  }

  private up(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.lost) this.change(false)
  }

  private change(isLost: boolean): void {
    this.timer = null
    this.lost = isLost
    for (const listener of this.listeners) listener(isLost)
  }
}
