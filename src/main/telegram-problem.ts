import { ConnectionLostError, FloodWaitError, SignedOutError } from '../core/telegram'
import type { TelegramProblem } from '../core/types'

/** Turns an error of a request into something the window can explain. */
export function toTelegramProblem(error: unknown): TelegramProblem {
  if (error instanceof SignedOutError) return 'signed-out'
  if (error instanceof FloodWaitError) return 'too-many'
  return error instanceof ConnectionLostError ? 'no-connection' : 'failed'
}
