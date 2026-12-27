import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describeError, stackOf } from './safe-error'

/** What the services tell the log. Names of files, folders, chats and people never go there. */
export interface Log {
  note: (line: string) => void
  problem: (what: string, error: unknown) => void
}

export interface LogFileOptions {
  /** The full log becomes the old one, and the one before it is gone: two files at most. */
  maxBytes?: number
  now?: () => Date
  /** Hears every line too: the terminal of `pnpm dev`. */
  echo?: (line: string) => void
}

const MAX_BYTES = 1_000_000

/** The story of the app on this Mac, to understand later what has happened. Goes nowhere else. */
export class LogFile implements Log {
  readonly path: string
  private readonly oldPath: string

  constructor(
    private readonly folder: string,
    private readonly options: LogFileOptions = {},
  ) {
    this.path = join(folder, 'teka.log')
    this.oldPath = join(folder, 'teka.old.log')
  }

  note(line: string): void {
    const { now, echo } = this.options
    echo?.(line)
    try {
      this.append(`${timeOf(now?.() ?? new Date())} ${line}\n`)
    } catch {
      // A full disk or a lost folder must not stop the work.
    }
  }

  problem(what: string, error: unknown): void {
    this.note([`${what}: ${describeError(error)}`, ...stackOf(error)].join('\n    '))
  }

  /** At once, so the last words before a crash are on the disk too. */
  private append(text: string): void {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 })
    const size = statSync(this.path, { throwIfNoEntry: false })?.size ?? 0
    const { maxBytes = MAX_BYTES } = this.options
    if (size > 0 && size + Buffer.byteLength(text) > maxBytes) renameSync(this.path, this.oldPath)
    appendFileSync(this.path, text, { mode: 0o600 })
  }
}

/** «2026-12-27 21:34:05», by the clock on the wall. */
function timeOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':')
  return `${day} ${time}`
}
