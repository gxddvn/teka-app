import type { UnpackedFolder, UnpackRecord } from '../core/temp-folder'

/** The record of unpacked files without a disk. */
export function memoryRecord(): UnpackRecord & { folders: UnpackedFolder[] } {
  const record = {
    folders: [] as UnpackedFolder[],
    read: () => Promise.resolve(record.folders),
    write: (folders: UnpackedFolder[]) => {
      record.folders = folders
      return Promise.resolve()
    },
  }
  return record
}
