import { buildPlan } from './plan'
import { scanFolder } from './scan'
import { buildTopics } from './topics'
import type { OpenFolder, RootArchive, ScanWarning, UploadPlan } from './types'
import type { UploadRules } from './upload-rules'
import { listArchive } from './zip'

export interface FolderPlan {
  plan: UploadPlan
  warnings: ScanWarning[]
}

/** Scans the root folder and its ZIP archives and builds the plan. Reads only. */
export async function planFolder(
  folder: OpenFolder,
  rules: UploadRules,
  signal?: AbortSignal,
): Promise<FolderPlan> {
  const scan = await scanFolder(folder.path, signal)
  const warnings = [...scan.warnings]
  const archives: RootArchive[] = []

  for (const { path, diskPath } of scan.archives) {
    const listing = await listArchive(diskPath, signal)
    archives.push({ name: path.join('/'), diskPath, files: listing.files })
    for (const warning of listing.warnings) {
      warnings.push({ ...warning, path: [...path, ...warning.path] })
    }
  }

  const topics = buildTopics({ rootName: folder.name, files: scan.files, archives })
  return { plan: buildPlan(topics, rules), warnings }
}
