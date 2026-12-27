import { access, constants, lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { CloudFiles } from './cloud-files'
import { isGap } from './done-folder'
import { DONE_FOLDER } from './names'
import { buildPlan } from './plan'
import { scanFolder } from './scan'
import { buildSources, type KnownTitles } from './sources'
import { clearUnpacked, isDiskFull, type ListedArchive, type TempFolder } from './temp-folder'
import type { OpenFolder, PrepareProgress, ScanWarning, UnpackedArchive, UploadPlan } from './types'
import type { UploadRules } from './upload-rules'
import { listArchive } from './zip'

export interface PrepareDeps {
  rules: UploadRules
  temp: TempFolder
  /** Free bytes on the disk that holds this folder. */
  freeSpace: (path: string) => Promise<number>
  /** Without it every file is taken for one that is on the disk. */
  cloud?: CloudFiles | undefined
  /** What the topics were called when a part of the folder was sent. */
  titles?: KnownTitles | undefined
  onProgress?: (progress: PrepareProgress) => void
}

export type PrepareResult =
  | { ok: true; plan: UploadPlan; warnings: ScanWarning[] }
  /** Nothing is left unpacked. `cloudSize` bytes are for files that are only in iCloud. */
  | { ok: false; need: number; free: number; cloudSize: number }

/** The app's own folders cannot be made in the root. */
export class ReadOnlyFolderError extends Error {
  constructor(options?: ErrorOptions) {
    super('The app cannot write to the folder', options)
    this.name = 'ReadOnlyFolderError'
  }
}

/** A Mac without any free space cannot work, so some of it stays untouched. */
const SPARE_BYTES = 500_000_000
/** The disk gives space in blocks, and thousands of small files take more than they weigh. */
const BLOCK_BYTES = 4096
/** Text can be packed 20 times, and only an archive made to fill the disk goes so much further. */
const SUSPICIOUS_RATIO = 200
const SUSPICIOUS_SIZE = 1_000_000_000

/**
 * Looks through the root, unpacks its ZIP archives to `_temp` and builds the plan. Checks the
 * free space first and unpacks nothing when there is not enough. Sends nothing.
 */
export async function prepareFolder(
  root: OpenFolder,
  { rules, temp, freeSpace, cloud, titles, onProgress }: PrepareDeps,
  signal?: AbortSignal,
): Promise<PrepareResult> {
  const progress: PrepareProgress = {
    stage: 'scanning',
    archive: null,
    size: 0,
    bytesDone: 0,
  }
  const tell = (changes: Partial<PrepareProgress>) => {
    Object.assign(progress, changes)
    onProgress?.({ ...progress })
  }
  tell({})

  // An earlier launch may have ended before it could clean up.
  await clearUnpacked(temp.record)
  await makeOwnFolders(root.path, temp.path)
  const { files, archives, warnings } = await scanFolder(root.path, signal, cloud?.find)

  // Every file comes here sooner or later, and a ZIP at once: nobody knows what is in it.
  const cloudSize = spaceFor(files.filter(isOnlyInCloud))
  const cloudArchives = archives.filter(isOnlyInCloud)
  if (cloudSize + cloudArchives.length > 0) {
    const need = cloudSize + spaceFor(cloudArchives) + SPARE_BYTES
    const free = await freeSpace(temp.path)
    if (free < need) return { ok: false, need, free, cloudSize: need - SPARE_BYTES }
  }

  const listed: ListedArchive[] = []
  for (const { path, diskPath, size, modifiedAt, isInCloud } of archives) {
    const name = path.join('/')
    if (isInCloud && cloud) {
      tell({ stage: 'downloading', archive: name })
      try {
        await cloud.download(diskPath, size, signal)
      } catch {
        signal?.throwIfAborted()
        warnings.push({ path: [name], reason: 'not-downloaded' })
        continue
      }
    }
    const listing = await listArchive(diskPath, signal)
    warnings.push(...listing.warnings.map((warning) => inArchive(name, warning)))
    if (isSuspicious(listing.files, size)) {
      warnings.push({ path: [name], reason: 'zip-suspicious' })
    } else if (listing.files.length > 0) {
      listed.push({ name, diskPath, size, modifiedAt, files: listing.files })
    }
  }

  const unpacked: UnpackedArchive[] = []
  if (listed.length > 0) {
    const unpackedSize = listed.reduce((sum, archive) => sum + spaceFor(archive.files), 0)
    const need = unpackedSize + cloudSize + SPARE_BYTES
    const free = await freeSpace(temp.path)
    if (free < need) return { ok: false, need, free, cloudSize }

    tell({ size: listed.reduce((sum, archive) => sum + sizeOf(archive.files), 0) })
    for (const archive of listed) {
      tell({ stage: 'unpacking', archive: archive.name })
      try {
        const result = await temp.unpack(archive, {
          ...(signal ? { signal } : {}),
          onBytes: (count) => tell({ bytesDone: progress.bytesDone + count }),
        })
        unpacked.push(result.archive)
        warnings.push(...result.warnings.map((warning) => inArchive(archive.name, warning)))
      } catch (error) {
        if (!isDiskFull(error)) throw error
        // Something else has filled the disk in the meantime.
        const left = await freeSpace(temp.path)
        await clearUnpacked(temp.record)
        return { ok: false, need, free: left + progress.bytesDone, cloudSize }
      }
    }
  }

  const sources = buildSources({ root, files, archives: unpacked, titles })
  const gaps = new Set(
    warnings.flatMap(({ path: [name], reason }) => (name && isGap(reason) ? [name] : [])),
  )
  return { ok: true, plan: buildPlan(sources, rules, gaps), warnings }
}

/** Shows at once whether the app will be able to move things here later. */
async function makeOwnFolders(root: string, temp: string): Promise<void> {
  try {
    // A folder that has disappeared is another problem and must not be made again.
    await access(root, constants.W_OK)
    for (const folder of [temp, join(root, DONE_FOLDER)]) {
      await mkdir(folder, { recursive: true })
      // A link would take the files out of the root, and the app could not clean up there.
      if (!(await lstat(folder)).isDirectory()) throw new Error('A link is in the way')
    }
  } catch (error) {
    throw new ReadOnlyFolderError({ cause: error })
  }
}

function inArchive(name: string, { path, reason }: ScanWarning): ScanWarning {
  return { path: [name, ...path], reason }
}

function isOnlyInCloud(file: { isInCloud?: boolean }): boolean {
  return file.isInCloud === true
}

function sizeOf(files: { size: number }[]): number {
  return files.reduce((sum, file) => sum + file.size, 0)
}

function spaceFor(files: { size: number }[]): number {
  return files.reduce((sum, { size }) => sum + Math.ceil(size / BLOCK_BYTES) * BLOCK_BYTES, 0)
}

function isSuspicious(files: { size: number }[], packedSize: number): boolean {
  const size = sizeOf(files)
  return size > SUSPICIOUS_SIZE && size > packedSize * SUSPICIOUS_RATIO
}
