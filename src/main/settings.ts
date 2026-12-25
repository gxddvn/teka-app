import { readFile } from 'node:fs/promises'
import { writePrivateFile } from './write-file'

export interface Settings {
  lastFolder: string | null
}

const DEFAULTS: Settings = { lastFolder: null }

/** Small JSON file in the app data folder. A missing or broken file gives the defaults. */
export class SettingsStore {
  constructor(private readonly file: string) {}

  async read(): Promise<Settings> {
    try {
      const data: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      const lastFolder = (data as Partial<Settings> | null)?.lastFolder
      return { lastFolder: typeof lastFolder === 'string' ? lastFolder : null }
    } catch {
      return DEFAULTS
    }
  }

  async write(settings: Settings): Promise<void> {
    await writePrivateFile(this.file, `${JSON.stringify(settings, null, 2)}\n`)
  }
}
