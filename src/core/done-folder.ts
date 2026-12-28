import { lstat, mkdir, open, rename } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { isHeld, whenFree } from './held-files'
import { isSameStamp, readStamp } from './local-files'
import { DONE_FOLDER } from './names'
import { filesOf } from './plan'
import { scanSubfolder } from './scan'
import type {
  FileStamp,
  PlannedSource,
  SourceOutcome,
  StayReason,
  TopicFile,
  WarningReason,
} from './types'

/** `changed` names files that lie there now, but are not the ones that were planned. */
export type TakeResult = SourceOutcome & { changed?: string[][] }

/** Nothing is lost when one of these does not get to Telegram: there are no bytes behind it. */
const EMPTY_HANDED: ReadonlySet<WarningReason> = new Set(['link', 'not-a-file'])

/** True when the warning is about something that only the disk still has. */
export function isGap(reason: WarningReason): boolean {
  return !EMPTY_HANDED.has(reason)
}

/**
 * The `_done` folder of the root. A source is moved here, always by a rename and never over
 * something else, and only when everything it holds right now is in Telegram.
 */
export class DoneFolder {
  private readonly path: string
  /** Loose files that have left already: the rest of them may follow after another attempt. */
  private readonly gone = new Set<TopicFile>()

  constructor(
    root: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.path = join(root, DONE_FOLDER)
  }

  /** `skipped` are files the owner already knows about: the plan has said that they stay. */
  async take(
    source: PlannedSource,
    sent: ReadonlySet<TopicFile>,
    skipped: readonly TopicFile[] = [],
  ): Promise<TakeResult> {
    const files = source.topics.flatMap(filesOf)
    try {
      switch (source.kind) {
        case 'archive':
          return await this.takeArchive(source, files, sent)
        case 'folder':
          return await this.takeFolder(source, files, sent, skipped)
        case 'loose':
          return await this.takeLoose(source, files, sent)
      }
    } catch (error) {
      return stays(whyNotMoved(error))
    }
  }

  private async takeArchive(
    source: PlannedSource,
    files: TopicFile[],
    sent: ReadonlySet<TopicFile>,
  ): Promise<SourceOutcome> {
    if (source.hasGaps || !files.every((file) => sent.has(file))) return stays('not-all-sent')
    return this.move(source.diskPath, async () =>
      (await isUnchanged(source)) ? null : stays('changed'),
    )
  }

  private takeFolder(
    source: PlannedSource,
    files: TopicFile[],
    sent: ReadonlySet<TopicFile>,
    skipped: readonly TopicFile[],
  ): Promise<TakeResult> {
    return this.move(source.diskPath, () => this.whyFolderStays(source, files, sent, skipped))
  }

  /** The owner may have put something into the folder since the plan was made. */
  private async whyFolderStays(
    { diskPath, name, hasGaps }: PlannedSource,
    files: TopicFile[],
    sent: ReadonlySet<TopicFile>,
    skipped: readonly TopicFile[],
  ): Promise<TakeResult | null> {
    const now = await scanSubfolder(diskPath, name)
    const planned = new Map(files.map((file) => [file.diskPath, file]))
    const left = now.files.filter((file) => {
      const known = planned.get(file.diskPath)
      return file.size > 0 && !(known && sent.has(known) && isSameStamp(known, file))
    })
    if (left.length === 0 && !now.warnings.some(({ reason }) => isGap(reason))) return null
    const isExpected = hasGaps || left.some((file) => planned.has(file.diskPath))
    const known = new Map(skipped.map((file) => [file.diskPath, file]))
    const changed = left.filter((file) => {
      const before = planned.get(file.diskPath)
      // One that was not sent is in the report anyway.
      if (before) return sent.has(before)
      // An empty one may have got its bytes since then.
      const passedOver = known.get(file.diskPath)
      return !passedOver || !isSameStamp(passedOver, file)
    })
    return stays(
      isExpected ? 'not-all-sent' : 'changed',
      changed.map(({ path }) => path),
    )
  }

  /** Every file leaves the root on its own. */
  private async takeLoose(
    { hasGaps }: PlannedSource,
    files: TopicFile[],
    sent: ReadonlySet<TopicFile>,
  ): Promise<TakeResult> {
    let outcome: TakeResult = hasGaps ? stays('not-all-sent') : { moved: true }
    const changed: string[][] = []
    for (const file of files) {
      if (this.gone.has(file)) continue
      if (!sent.has(file)) {
        outcome = stays('not-all-sent')
        continue
      }
      try {
        const result = await this.move(file.diskPath, async () =>
          (await isUnchanged(file)) ? null : stays('changed'),
        )
        if (result.moved) {
          this.gone.add(file)
        } else {
          outcome = result
          changed.push([file.name])
        }
      } catch (error) {
        outcome = stays(whyNotMoved(error))
      }
    }
    return outcome.moved ? outcome : stays(outcome.reason, changed)
  }

  private async move(
    from: string,
    whyStays: () => Promise<TakeResult | null>,
  ): Promise<TakeResult> {
    const reason = await whyStays()
    if (reason) return reason
    await mkdir(this.path, { recursive: true })
    let attempts = 0
    const change = await whenFree(async () => {
      attempts += 1
      // Whoever held it a moment ago may have changed it, or have taken the place in `_done`.
      const newReason = attempts > 1 ? await whyStays() : null
      if (!newReason) await rename(from, await this.freePlace(from))
      return newReason
    })
    if (change) return change
    // The journal forgets the source right after this. If the power went off and took the move
    // back, everything would be sent again.
    await flushFolder(this.path)
    await flushFolder(dirname(from))
    return { moved: true }
  }

  private async freePlace(from: string): Promise<string> {
    const name = basename(from)
    const isFolder = (await lstat(from)).isDirectory()
    const end = isFolder ? '' : extname(name)
    const start = end ? name.slice(0, -end.length) : name
    const date = toDay(this.now())
    for (let copy = 0; ; copy += 1) {
      const note = copy === 0 ? '' : copy === 1 ? ` (${date})` : ` (${date}, ${copy})`
      const place = join(this.path, `${start}${note}${end}`)
      if (await isFree(place)) return place
    }
  }
}

function stays(reason: StayReason, changed: string[][] = []): TakeResult {
  return { moved: false, reason, ...(changed.length > 0 ? { changed } : {}) }
}

function whyNotMoved(error: unknown): StayReason {
  return isHeld(error) ? 'in-use' : 'move-failed'
}

/** Not every disk can do that, and the move itself has succeeded. */
async function flushFolder(path: string): Promise<void> {
  try {
    const folder = await open(path)
    await folder.sync().finally(() => folder.close())
  } catch {
    // Without it only a loss of power in this very second is dangerous.
  }
}

async function isUnchanged(file: { diskPath: string } & FileStamp): Promise<boolean> {
  return isSameStamp(file, await readStamp(file.diskPath))
}

/** Only a clear «there is no such file» counts: a rename would silently replace a file. */
async function isFree(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return false
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw error
  }
}

/** The day by the clock of the owner, for example «2026-12-26». */
function toDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
