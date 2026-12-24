/** Domain types shared by the logic, main and the window. No runtime code and no Node imports. */

export type FolderProblem = 'not-a-folder' | 'missing' | 'no-access'

export interface OpenFolder {
  path: string
  name: string
}

export type FolderResult =
  ({ ok: true } & OpenFolder) | { ok: false; path: string; problem: FolderProblem }

export type WarningReason =
  /** No permission to read. */
  | 'no-access'
  /** Could not be read for another reason, for example it disappeared during the scan. */
  | 'unreadable'
  /** Symbolic links are never followed. */
  | 'link'
  /** A socket, pipe or device. */
  | 'not-a-file'

export interface ScanWarning {
  /** Names from the root folder down to the item. */
  path: string[]
  reason: WarningReason
}

export interface ScannedFile {
  /** Names from the root folder down to the file, in composed Unicode. */
  path: string[]
  /** Exact path on disk, for reading. */
  diskPath: string
  size: number
  modifiedAt: number
}

export interface ScanResult {
  /** All files except the ZIP archives of the root, in natural order. */
  files: ScannedFile[]
  /** ZIP archives that lie directly in the root. Deeper ones are ordinary files. */
  archives: ScannedFile[]
  warnings: ScanWarning[]
}
