import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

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
    await mkdir(dirname(this.file), { recursive: true })
    // Write aside and rename, so a crash never leaves half a file.
    const draft = `${this.file}.tmp`
    await writeFile(draft, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
    await rename(draft, this.file)
  }
}
