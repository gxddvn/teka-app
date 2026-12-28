import { open, stat, type FileHandle } from 'node:fs/promises'
import type { FilePart } from './file-parts'
import type { FileContent } from './telegram'
import type { FileProblem, FileStamp, TopicFile } from './types'

/** The file cannot be sent, but the rest of the plan can go on. */
export class FileProblemError extends Error {
  constructor(
    readonly problem: FileProblem,
    options?: ErrorOptions,
  ) {
    super(`The file cannot be sent: ${problem}`, options)
    this.name = 'FileProblemError'
  }
}

/** A file on the disk that is ready to be sent. The stamp tells what it was like in the plan. */
export type LocalFile = Pick<TopicFile, 'name' | 'diskPath' | keyof FileStamp>

export interface OpenContent extends FileContent {
  close(): Promise<void>
}

/**
 * Opens the file, or one piece of it, for sending. Reading fails when the file is not the one from
 * the plan any more.
 */
export async function openContent(
  file: LocalFile,
  { name, offset, size }: FilePart = { name: file.name, offset: 0, size: file.size },
): Promise<OpenContent> {
  const { diskPath } = file
  let handle: FileHandle
  try {
    handle = await open(diskPath, 'r')
  } catch (error) {
    throw toFileProblem(error)
  }
  const check = async () => {
    const { size: sizeNow, mtimeMs } = await handle.stat()
    if (!isSameStamp(file, { size: sizeNow, modifiedAt: mtimeMs }))
      throw new FileProblemError('changed')
  }

  let position = 0
  try {
    await check()
  } catch (error) {
    await handle.close()
    throw toFileProblem(error)
  }
  return {
    name,
    size,
    async read(into) {
      const length = Math.min(into.length, size - position)
      if (length === 0) return 0
      try {
        const { bytesRead } = await handle.read(into, 0, length, offset + position)
        position += bytesRead
        // Somebody may write to the file while it is being sent.
        if (bytesRead === 0 || position === size) await check()
        if (bytesRead === 0) throw new FileProblemError('changed')
        return bytesRead
      } catch (error) {
        throw toFileProblem(error)
      }
    },
    close: () => handle.close(),
  }
}

export async function readStamp(diskPath: string): Promise<FileStamp> {
  try {
    const { size, mtimeMs } = await stat(diskPath)
    return { size, modifiedAt: mtimeMs }
  } catch (error) {
    throw toFileProblem(error)
  }
}

export function isSameStamp(a: FileStamp, b: FileStamp): boolean {
  return a.size === b.size && a.modifiedAt === b.modifiedAt
}

const PROBLEMS: Partial<Record<string, FileProblem>> = {
  ENOENT: 'missing',
  ENOTDIR: 'missing',
  EACCES: 'no-access',
  EPERM: 'no-access',
  EBUSY: 'in-use',
  // Some clouds give a file bit by bit, so it may also stop in the middle.
  ETIMEDOUT: 'not-downloaded',
  EDEADLK: 'not-downloaded',
}
/** Node does not know the name of `EDEADLK` on a Mac. */
const NO_BYTES = -11

function toFileProblem(error: unknown): FileProblemError {
  if (error instanceof FileProblemError) return error
  const { code, errno } = error as NodeJS.ErrnoException
  const problem = errno === NO_BYTES ? 'not-downloaded' : PROBLEMS[code ?? '']
  return new FileProblemError(problem ?? 'unreadable', { cause: error })
}
