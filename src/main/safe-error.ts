import { basename } from 'node:path'

/**
 * Errors in words that are safe to keep. The message of an error is never one of them: it may name
 * a file of the owner or repeat a request with a key, a password or a session in it. The kind of
 * the error, its codes and the place in our code say enough.
 */

/** «ENOENT», «TOPIC_CLOSED»: what the system, SQLite and Telegram call their errors. */
const CODE = /^[A-Z][A-Z0-9_]{1,60}$/
const KIND = /^[A-Za-z]{1,40}$/
const SYSCALL = /^[a-z_]{1,20}$/
const FRAME = /^ +at (?:async )?(?:([\w$.<># ]{1,80}) (?:\[as \w+\] )?\()?([^()]+):(\d+):(\d+)\)?$/

const MAX_CAUSES = 4
const MAX_FRAMES = 8

/** One line: «ConnectionLostError ← Error ECONNRESET read». */
export function describeError(error: unknown): string {
  const parts: string[] = []
  for (let it = error; it !== undefined && it !== null && parts.length < MAX_CAUSES;) {
    parts.push(describeOne(it))
    it = typeof it === 'object' && 'cause' in it ? it.cause : null
  }
  return parts.join(' ← ') || 'nothing is known'
}

function describeOne(error: unknown): string {
  if (typeof error !== 'object' || error === null) return `a ${typeof error}`
  // `text` is the name of an error of Telegram in `mtcute`, `errcode` is a number of SQLite.
  const { name, code, syscall, text, errcode } = error as Record<string, unknown>
  const known = [
    matching(name, KIND) ?? 'an object',
    matching(code, CODE) ?? (isCode(code) ? String(code) : null),
    matching(text, CODE),
    isCode(errcode) ? String(errcode) : null,
    matching(syscall, SYSCALL),
  ]
  return known.filter((part) => part !== null).join(' ')
}

/** Where it happened: functions and places in the code, without the folders on this Mac. */
export function stackOf(error: unknown): string[] {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return []
  const { stack, message } = error
  const start = stack.indexOf(message)
  const frames: string[] = []
  // The stack begins with the message, and that may have any lines in it.
  for (const line of (start < 0 ? '' : stack.slice(start + message.length)).split('\n')) {
    const [, where, file, row, column] = FRAME.exec(line) ?? []
    if (file === undefined) continue
    frames.push(`at ${where ?? '?'} (${basename(file)}:${String(row)}:${String(column)})`)
    if (frames.length === MAX_FRAMES) break
  }
  return frames
}

function matching(value: unknown, pattern: RegExp): string | null {
  return typeof value === 'string' && pattern.test(value) ? value : null
}

/** Codes are short; a long number may be a phone or an id of the app. */
function isCode(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) < 10_000
}
