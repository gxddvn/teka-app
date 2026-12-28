import { lstat, mkdir, rename, rm, rmdir, stat, unlink, utimes } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { whenFree } from './held-files'
import { listFolder } from './list-folder'
import { isSystemJunk, TEMP_FOLDER } from './names'
import { cleanTitle } from './topic-title'
import type {
  ArchivedFile,
  FileStamp,
  ScannedFile,
  ScanWarning,
  UnpackedArchive,
  WarningReason,
} from './types'
import { folderName, layOutFiles, PART_NAME } from './unpack-layout'
import { ArchiveReader } from './zip-extract'

/** A folder that the app has made in `_temp`, with everything it was going to put there. */
export interface UnpackedFolder {
  path: string
  /** Paths are relative to the folder. */
  files: ({ path: string } & FileStamp)[]
}

/** Survives a crash, so the next launch knows what the app has left behind. */
export interface UnpackRecord {
  read: () => Promise<UnpackedFolder[]>
  write: (folders: UnpackedFolder[]) => Promise<void>
}

export interface ListedArchive extends FileStamp {
  name: string
  diskPath: string
  files: ArchivedFile[]
}

export interface UnpackResult {
  archive: UnpackedArchive
  /** Files that could not be unpacked. Paths are relative to the archive. */
  warnings: ScanWarning[]
}

/** True when the disk is full. Nothing more can be unpacked then. */
export function isDiskFull(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOSPC'
}

/** Some disks keep the time of a file only to two seconds. */
const SAME_TIME_MS = 2000

/**
 * The `_temp` folder of the root. ZIP archives are unpacked here, each to a folder of its own.
 * Removes only files that it has put here itself and that nobody has changed since then.
 */
export class TempFolder {
  readonly path: string
  /** Folders of unpacked archives by the path of the ZIP. */
  private readonly folders = new Map<string, string>()

  constructor(
    root: string,
    readonly record: UnpackRecord,
  ) {
    this.path = join(root, TEMP_FOLDER)
  }

  /**
   * Unpacks the listed files. A file that is damaged or does not fit the disk becomes a warning,
   * a full disk stops everything.
   */
  async unpack(
    archive: ListedArchive,
    { signal, onBytes }: { signal?: AbortSignal; onBytes?: (count: number) => void } = {},
  ): Promise<UnpackResult> {
    const { files, ...source } = archive
    const folder = await this.makeFolder(archive.name)
    this.folders.set(archive.diskPath, folder)
    const places = layOutFiles(files, folder)
    const items = files.map((file, index) => ({
      file: { ...file, modifiedAt: usableTime(file.modifiedAt) },
      place: places[index] ?? '',
    }))
    // Written down before the first byte: a crash may happen at any moment after it.
    const planned = items.map(({ file: { size, modifiedAt }, place: path }) => {
      return { path, size, modifiedAt }
    })
    await this.record.write([...(await this.record.read()), { path: folder, files: planned }])

    const result: UnpackResult = { archive: { ...source, files: [] }, warnings: [] }
    let reader: ArchiveReader
    try {
      reader = await ArchiveReader.open(archive.diskPath, signal)
    } catch (error) {
      signal?.throwIfAborted()
      result.warnings.push({ path: [], reason: toReason(error) })
      return result
    }
    const part = join(folder, PART_NAME)
    try {
      for (const { file, place } of items) {
        signal?.throwIfAborted()
        const target = join(folder, place)
        try {
          await mkdir(dirname(target), { recursive: true })
          await reader.extract(file, part, {
            ...(signal ? { signal } : {}),
            ...(onBytes ? { onBytes } : {}),
          })
          result.archive.files.push(await putInPlace(part, target, file))
        } catch (error) {
          signal?.throwIfAborted()
          if (isDiskFull(error)) throw error
          result.warnings.push({ path: file.path, reason: toReason(error) })
        }
      }
    } finally {
      reader.close()
      await rm(part, { force: true })
    }
    return result
  }

  /** Removes what was unpacked from one ZIP. */
  async remove(archivePath: string): Promise<void> {
    const folder = this.folders.get(archivePath)
    this.folders.delete(archivePath)
    if (folder !== undefined) await removeRecorded(this.record, ({ path }) => path === folder)
  }

  /** Never uses a folder that is already there: it belongs to somebody else. */
  private async makeFolder(archiveName: string): Promise<string> {
    const name = folderName(cleanTitle(archiveName.replace(/\.zip$/i, '')))
    for (let copy = 1; ; copy += 1) {
      const folder = join(this.path, copy === 1 ? name : `${name} (${copy})`)
      try {
        await mkdir(folder)
        return folder
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }
}

/** Removes everything that the app has ever unpacked, in this root and in all others. */
export async function clearUnpacked(record: UnpackRecord): Promise<void> {
  await removeRecorded(record, yes)
}

async function removeRecorded(
  record: UnpackRecord,
  isWanted: (folder: UnpackedFolder) => boolean,
): Promise<void> {
  const recorded = await record.read()
  if (!recorded.some(isWanted)) return
  const left: UnpackedFolder[] = []
  for (const folder of recorded) {
    // What cannot be removed now stays in the record for the next time.
    const isRemoved = isWanted(folder) && (await removeUnpacked(folder).then(yes, no))
    if (!isRemoved) left.push(folder)
  }
  await record.write(left)
}

/** Gives the whole file its name and date. Never replaces anything. */
async function putInPlace(part: string, target: string, file: ArchivedFile): Promise<ScannedFile> {
  const time = new Date(file.modifiedAt)
  await utimes(part, time, time)
  await whenFree(async () => {
    if (await exists(target)) throw new Error('The disk takes two different names for the same one')
    await rename(part, target)
  })
  const { size, mtimeMs } = await stat(target)
  const { path, crc32 } = file
  return { path, diskPath: target, size, modifiedAt: mtimeMs, crc32 }
}

async function removeUnpacked({ path: root, files }: UnpackedFolder): Promise<void> {
  // The disk with it may be unplugged just now.
  if (!(await isFolder(dirname(root)))) throw new Error('The folder is out of reach')
  const folders = new Set([root])
  for (const { path } of files) {
    const parts = path.split('/').slice(0, -1)
    parts.forEach((_, depth) => folders.add(join(root, ...parts.slice(0, depth + 1))))
  }
  // Something else may stand in place of a folder by now, for example a link to another one.
  const real = new Set<string>()
  for (const folder of [...folders].sort((a, b) => a.length - b.length)) {
    const isOurs = folder === root || real.has(dirname(folder))
    if (isOurs && (await isFolder(folder))) real.add(folder)
  }

  if (real.has(root)) await whenFree(() => rm(join(root, PART_NAME), { force: true }))
  for (const file of files) {
    const target = join(root, file.path)
    if (!real.has(dirname(target))) continue
    // Whoever holds it may be changing it, so every attempt looks at it again.
    await whenFree(async () => {
      if (await isUntouched(target, file)) await unlink(target)
    })
  }
  // The deepest go first. A folder with anything foreign inside is not empty and stays.
  for (const folder of [...real].sort((a, b) => b.length - a.length)) await removeEmpty(folder)
}

async function removeEmpty(folder: string): Promise<void> {
  // One folder may be listed twice when a ZIP writes its name now with «Ф» and now with «ф».
  if (!(await isFolder(folder))) return
  const entries = await listFolder(folder)
  // Finder leaves its notes in every folder that was looked at.
  if (!entries.every(({ name, kind }) => kind === 'file' && isSystemJunk(name))) return
  for (const { name } of entries) await whenFree(() => unlink(join(folder, name)))
  await whenFree(() => rmdir(folder))
}

const yes = () => true
const no = () => false

async function isFolder(path: string): Promise<boolean> {
  return lstat(path).then((stats) => stats.isDirectory(), no)
}

async function isUntouched(path: string, { size, modifiedAt }: FileStamp): Promise<boolean> {
  return lstat(path).then(
    (stats) =>
      stats.isFile() && stats.size === size && Math.abs(stats.mtimeMs - modifiedAt) < SAME_TIME_MS,
    no,
  )
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(yes, no)
}

/** A ZIP may hold any numbers instead of a date, and not every disk can keep them. */
function usableTime(time: number): number {
  const earliest = Date.UTC(1980, 0, 2)
  const latest = Date.UTC(2100, 0)
  return time >= earliest && time <= latest ? Math.floor(time / 1000) * 1000 : earliest
}

function toReason(error: unknown): WarningReason {
  const { code } = error as NodeJS.ErrnoException
  if (code === 'EACCES' || code === 'EPERM') return 'no-access'
  if (code === 'EBUSY') return 'in-use'
  // Without a system code it is the content of the archive that is wrong.
  return code === undefined || code.startsWith('Z_') ? 'zip-damaged' : 'unreadable'
}
