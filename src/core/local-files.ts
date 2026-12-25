import { mkdtemp, open, rm, stat, type FileHandle } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { FileContent } from './telegram'
import type { FileProblem, FileSource, TopicFile } from './types'
import { ArchiveReader } from './zip-extract'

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

/** What the file was like when the plan was built. */
export interface FileStamp {
  size: number
  modifiedAt: number
}

/** A file on the disk that is ready to be sent. */
export interface LocalFile extends FileStamp {
  name: string
  diskPath: string
}

export interface OpenContent extends FileContent {
  close(): Promise<void>
}

/**
 * Gives every file of the plan a place on the disk. Files from a ZIP are unpacked one by one to
 * a folder of the app itself and removed right after use. Files of the owner are only read.
 */
export class LocalFiles {
  private archive: { path: string; stamp: FileStamp; reader: ArchiveReader } | null = null
  private unpackDir: string | null = null

  /** `tempRoot` is where the folder for unpacked files is made. */
  constructor(private readonly tempRoot: string) {}

  async use<T>(
    file: TopicFile,
    work: (local: LocalFile) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const { name, size, modifiedAt, source } = file
    if (source.kind === 'disk') {
      return work({ name, size, modifiedAt, diskPath: source.diskPath })
    }
    this.unpackDir ??= await mkdtemp(join(this.tempRoot, 'teka-unpacked-'))
    // Names from a ZIP can be too long for the disk; only the extension helps the system tools.
    const extension = /^\.\w{1,10}$/.exec(extname(name))?.[0] ?? ''
    const diskPath = join(this.unpackDir, `file${extension}`)
    try {
      await this.unpack(source, size, diskPath, signal)
      return await work({ name, diskPath, ...(await readStamp(diskPath)) })
    } finally {
      await rm(diskPath, { force: true })
    }
  }

  async close(): Promise<void> {
    this.closeArchive()
    if (this.unpackDir !== null) await rm(this.unpackDir, { recursive: true, force: true })
    this.unpackDir = null
  }

  private async unpack(
    source: Extract<FileSource, { kind: 'archive' }>,
    size: number,
    target: string,
    signal?: AbortSignal,
  ): Promise<void> {
    try {
      const reader = await this.openArchive(source.archivePath, signal)
      if (!(await reader.extract(source, size, target, signal)))
        throw new FileProblemError('changed')
    } catch (error) {
      signal?.throwIfAborted()
      if (error instanceof FileProblemError) throw error
      const { code } = error as NodeJS.ErrnoException
      // Without a system code it is the content of the archive that is wrong.
      throw code === undefined || code.startsWith('Z_')
        ? new FileProblemError('zip-damaged', { cause: error })
        : toFileProblem(error)
    }
  }

  /** Files of one archive usually go in a row, so the last archive stays open. */
  private async openArchive(path: string, signal?: AbortSignal): Promise<ArchiveReader> {
    const stamp = await readStamp(path)
    if (this.archive?.path === path && isSame(this.archive.stamp, stamp)) return this.archive.reader
    this.closeArchive()
    const reader = await ArchiveReader.open(path, signal)
    this.archive = { path, stamp, reader }
    return reader
  }

  private closeArchive(): void {
    this.archive?.reader.close()
    this.archive = null
  }
}

/** Opens the file for sending. Reading fails when the file is not the one from the plan any more. */
export async function openContent(file: LocalFile): Promise<OpenContent> {
  const { name, size, diskPath } = file
  let handle: FileHandle
  try {
    handle = await open(diskPath, 'r')
  } catch (error) {
    throw toFileProblem(error)
  }
  const check = async () => {
    const { size: sizeNow, mtimeMs } = await handle.stat()
    if (!isSame(file, { size: sizeNow, modifiedAt: mtimeMs })) throw new FileProblemError('changed')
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
        const { bytesRead } = await handle.read(into, 0, length, position)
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

async function readStamp(diskPath: string): Promise<FileStamp> {
  try {
    const { size, mtimeMs } = await stat(diskPath)
    return { size, modifiedAt: mtimeMs }
  } catch (error) {
    throw toFileProblem(error)
  }
}

function isSame(a: FileStamp, b: FileStamp): boolean {
  return a.size === b.size && a.modifiedAt === b.modifiedAt
}

const PROBLEMS: Partial<Record<string, FileProblem>> = {
  ENOENT: 'missing',
  ENOTDIR: 'missing',
  EACCES: 'no-access',
  EPERM: 'no-access',
  ENOSPC: 'no-space',
}

function toFileProblem(error: unknown): FileProblemError {
  if (error instanceof FileProblemError) return error
  const { code } = error as NodeJS.ErrnoException
  return new FileProblemError(PROBLEMS[code ?? ''] ?? 'unreadable', { cause: error })
}
