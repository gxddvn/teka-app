import { open, type FileHandle } from 'node:fs/promises'
import { openPromise, type Entry } from 'yauzl'
import { isSystemJunk, normalizeName } from './names'
import type { ArchivedFile, ArchiveListing, ScanWarning, WarningReason } from './types'
import { decodeEntryName } from './zip-names'

const DIRECTORY_ENTRY_SIZE = 46
const END_RECORD_SIZE = 22
const END_RECORD_SIGNATURE = 0x06054b50
const ZIP64_LOCATOR_SIZE = 20
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50
const MAX_COMMENT_SIZE = 0xffff

const FILE_TYPE_MASK = 0o170000
const SYMLINK_TYPE = 0o120000

/**
 * Lists the files of a ZIP without unpacking it. Never throws for a bad archive:
 * it comes back empty with a warning, so the rest of the plan still works.
 */
export async function listArchive(diskPath: string, signal?: AbortSignal): Promise<ArchiveListing> {
  try {
    return await readEntries(diskPath, signal)
  } catch (error) {
    signal?.throwIfAborted()
    return unusable(toReason(error))
  }
}

async function readEntries(diskPath: string, signal?: AbortSignal): Promise<ArchiveListing> {
  const directory = await readDirectoryInfo(diskPath)
  if (directory?.overflow) return unusable('zip-overflow')

  const files: ArchivedFile[] = []
  const warnings: ScanWarning[] = []
  let bytesRead = 0

  const zip = await openPromise(diskPath, { decodeStrings: false })
  for await (const entry of zip.eachEntry()) {
    signal?.throwIfAborted()
    bytesRead +=
      DIRECTORY_ENTRY_SIZE + entry.fileNameLength + entry.extraFieldLength + entry.fileCommentLength

    const name = entryName(entry)
    if (name.endsWith('/')) continue

    const path = toSafePath(name)
    if (path === null) {
      warnings.push({ path: [name], reason: 'zip-unsafe-path' })
      continue
    }
    if (path.length === 0 || path.some(isSystemJunk)) continue
    // One password usually covers the whole archive, and a part of it is of no use.
    if (entry.isEncrypted()) return unusable('zip-encrypted')
    if (isSymlink(entry)) {
      warnings.push({ path, reason: 'link' })
    } else if (!entry.canDecodeFileData()) {
      warnings.push({ path, reason: 'zip-unsupported' })
    } else {
      files.push({
        path,
        size: entry.uncompressedSize,
        modifiedAt: entry.getLastModDate().getTime(),
        crc32: entry.crc32,
      })
    }
  }

  // The declared count wrapped around 65 536: more entries follow the last one that was read.
  if (directory && bytesRead < directory.size) return unusable('zip-overflow')
  return { files, warnings }
}

/** Where the file lies in the archive, as in `ArchivedFile`; null for an unsafe name. */
export function entryPath(entry: Entry): string[] | null {
  return toSafePath(entryName(entry))
}

function entryName(entry: Entry): string {
  return normalizeName(decodeEntryName(entry).replaceAll('\\', '/'))
}

function unusable(reason: WarningReason): ArchiveListing {
  return { files: [], warnings: [{ path: [], reason }] }
}

/** Null for a name that could end up outside the folder it is unpacked to. */
function toSafePath(name: string): string[] | null {
  if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.includes('\0')) return null
  const parts = name.split('/').filter((part) => part !== '' && part !== '.')
  return parts.includes('..') ? null : parts
}

function isSymlink(entry: Entry): boolean {
  return ((entry.externalFileAttributes >>> 16) & FILE_TYPE_MASK) === SYMLINK_TYPE
}

function toReason(error: unknown): WarningReason {
  const { code, message } = error as NodeJS.ErrnoException
  if (code === 'EACCES' || code === 'EPERM') return 'no-access'
  if (code === 'EBUSY') return 'in-use'
  if (code !== undefined) return 'unreadable'
  return message.includes('encryption') ? 'zip-encrypted' : 'zip-damaged'
}

interface DirectoryInfo {
  /** Bytes taken by the list of files. */
  size: number
  /** The list starts past 4 GB, but its position was cut to 32 bits. */
  overflow: boolean
}

/**
 * The Mac archiver does not know ZIP64. Past 4 GB or 65 535 entries it silently writes numbers
 * that wrapped around, and yauzl trusts them. This finds such archives.
 * Null for ZIP64, where the numbers are right, and for files without an end record.
 */
async function readDirectoryInfo(diskPath: string): Promise<DirectoryInfo | null> {
  const file = await open(diskPath, 'r')
  try {
    const { tail, start } = await readTail(file)
    for (let at = tail.length - END_RECORD_SIZE; at >= 0; at -= 1) {
      if (tail.readUInt32LE(at) !== END_RECORD_SIGNATURE) continue
      if (tail.readUInt16LE(at + 20) !== tail.length - at - END_RECORD_SIZE) continue
      const locatorAt = at - ZIP64_LOCATOR_SIZE
      if (locatorAt >= 0 && tail.readUInt32LE(locatorAt) === ZIP64_LOCATOR_SIGNATURE) return null
      const size = tail.readUInt32LE(at + 12)
      const offset = tail.readUInt32LE(at + 16)
      const realOffset = start + at - size
      return { size, overflow: realOffset - offset >= 2 ** 32 }
    }
    return null
  } finally {
    await file.close()
  }
}

async function readTail(file: FileHandle): Promise<{ tail: Buffer; start: number }> {
  const { size } = await file.stat()
  const length = Math.min(size, ZIP64_LOCATOR_SIZE + END_RECORD_SIZE + MAX_COMMENT_SIZE)
  const start = size - length
  const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, start)
  return { tail: buffer.subarray(0, bytesRead), start }
}
