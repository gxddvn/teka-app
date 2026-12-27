import { checkRootFolder } from '../core/root-folder'
import type { FolderResult } from '../core/types'
import type { SettingsStore } from './settings'

export interface FolderServiceDeps {
  settings: Pick<SettingsStore, 'read' | 'update'>
  /** Shows the system dialog; null when the owner cancelled it. */
  pickFolder: (startIn: string | null) => Promise<string | null>
}

/** Knows which root folder is open now. A failed attempt keeps the previous one. */
export class FolderService {
  constructor(private readonly deps: FolderServiceDeps) {}

  async choose(): Promise<FolderResult | null> {
    const { lastFolder } = await this.deps.settings.read()
    const path = await this.deps.pickFolder(lastFolder)
    return path === null ? null : this.open(path)
  }

  async open(path: string): Promise<FolderResult> {
    const result = await checkRootFolder(path)
    if (result.ok) await this.deps.settings.update({ lastFolder: result.path })
    return result
  }

  async last(): Promise<FolderResult | null> {
    const { lastFolder } = await this.deps.settings.read()
    return lastFolder === null ? null : checkRootFolder(lastFolder)
  }
}
