import { FileProblemError } from '../../core/local-files'
import { MtArgumentError, MtPeerNotFoundError, tl } from '@mtcute/node'
import {
  ConnectionLostError,
  DuplicateMessageError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
} from '../../core/telegram'

const { RpcError } = tl

const WAIT = /^(?:FLOOD|SLOWMODE|FLOOD_PREMIUM|FLOOD_TEST_PHONE)_WAIT_/

/** Turns an error of the library into one the logic understands. */
export function toTelegramError(error: unknown): unknown {
  if (!RpcError.is(error)) {
    // Our own cancellation, mistake or unreadable file, not a problem of the connection.
    const isOurs = [TypeError, MtArgumentError, MtPeerNotFoundError, FileProblemError].some(
      (type) => error instanceof type,
    )
    if (isOurs || (error as Error | null)?.name === 'AbortError') return error
    return new ConnectionLostError({ cause: error })
  }
  const { code, text } = error
  if (code === RpcError.FLOOD || WAIT.test(text)) return new FloodWaitError(secondsOf(error))
  if (text === 'RANDOM_ID_DUPLICATE') return new DuplicateMessageError()
  // The key works for one connection at a time; after this error it never works again.
  if (code === RpcError.UNAUTHORIZED || text === 'AUTH_KEY_DUPLICATED') return new SignedOutError()
  return new TelegramRefusal(text)
}

/** Runs a request and translates its errors. */
export async function translated<T>(request: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await request()
  } catch (error) {
    signal?.throwIfAborted()
    throw toTelegramError(error)
  }
}

function secondsOf(error: tl.RpcError): number {
  const { seconds } = error as tl.RpcError & { seconds?: unknown }
  const value = typeof seconds === 'number' ? seconds : Number(/\d+$/.exec(error.text)?.[0])
  // An unknown number must not turn into a busy loop.
  return Number.isFinite(value) && value > 0 ? value : 1
}
