import { ConnectionLostError, FloodWaitError, TelegramRefusal } from './telegram'
import type { UploadWait } from './types'

const MAX_RETRY_PAUSE_S = 60
/** After so many failures it is worth asking whether the connection is really the reason. */
const SUSPICIOUS_FAILURES = 6
/** One is not enough: the network may have come back just between the request and the question. */
const FAILURES_WHILE_ONLINE = 3
/** Our own code: the server answers other requests, but never this one. It may even have done it. */
export const NO_ANSWER = 'NO_ANSWER'

export interface PatienceDeps {
  /** Any simple request: tells whether the server answers at all. */
  ask: (signal: AbortSignal) => Promise<unknown>
  pause: (ms: number, signal: AbortSignal) => Promise<void>
  onWait: (wait: UploadWait | null) => void
  onTrouble?: ((error: unknown) => void) | undefined
}

/** Waits when Telegram asks for it or when the network is down, as long as it takes. */
export class Patience {
  constructor(
    private readonly deps: PatienceDeps,
    private readonly signal: AbortSignal,
  ) {}

  /** Repeats a request until it gets an answer. */
  async persist<T>(request: () => Promise<T>): Promise<T> {
    let whileOnline = 0
    for (let failures = 0; ;) {
      this.signal.throwIfAborted()
      try {
        return await request()
      } catch (error) {
        this.signal.throwIfAborted()
        // A wait is not a trouble: everybody sees it in the progress.
        if (!(error instanceof FloodWaitError)) this.deps.onTrouble?.(error)
        if (error instanceof FloodWaitError) {
          await this.wait('flood', error.seconds)
        } else if (error instanceof ConnectionLostError) {
          failures += 1
          const isSuspicious = failures >= SUSPICIOUS_FAILURES && (await this.isOnline())
          whileOnline = isSuspicious ? whileOnline + 1 : 0
          if (whileOnline === FAILURES_WHILE_ONLINE) throw new TelegramRefusal(NO_ANSWER)
          await this.wait('no-connection', Math.min(2 ** (failures - 1), MAX_RETRY_PAUSE_S))
        } else {
          throw error
        }
      }
    }
  }

  private async wait(reason: TelegramWait, seconds: number): Promise<void> {
    this.deps.onWait(waitFor(reason, seconds))
    await this.deps.pause(seconds * 1000, this.signal)
    this.deps.onWait(null)
  }

  private async isOnline(): Promise<boolean> {
    try {
      await this.deps.ask(this.signal)
      return true
    } catch (error) {
      if (error instanceof ConnectionLostError || error instanceof FloodWaitError) return false
      throw error
    }
  }
}

type TelegramWait = Exclude<UploadWait['reason'], 'icloud'>

export function waitFor(reason: TelegramWait, seconds: number): UploadWait {
  return { reason, until: Date.now() + seconds * 1000 }
}
