import { readFile } from 'node:fs/promises'
import { isLanguage, type Language } from '../shared/language'
import { writePrivateFile } from './write-file'

export interface Settings {
  lastFolder: string | null
  /** The Telegram group that was chosen last. */
  lastChatId: number | null
  /** Null until somebody or something has chosen one. */
  language: Language | null
}

/** Small JSON file in the app data folder. A missing or broken file gives the defaults. */
export class SettingsStore {
  private lastWrite: Promise<void> = Promise.resolve()

  constructor(private readonly file: string) {}

  async read(): Promise<Settings> {
    const { lastFolder, lastChatId, language } = await this.readRaw()
    return {
      lastFolder: typeof lastFolder === 'string' ? lastFolder : null,
      lastChatId: Number.isSafeInteger(lastChatId) ? Number(lastChatId) : null,
      language: isLanguage(language) ? language : null,
    }
  }

  private async readRaw(): Promise<Partial<Record<keyof Settings, unknown>>> {
    try {
      const data: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      return data ?? {}
    } catch {
      return {}
    }
  }

  /** Changes only the given settings. Writes go one by one, so none of them is lost. */
  update(changes: Partial<Settings>): Promise<void> {
    const write = async () => {
      const settings = { ...(await this.read()), ...changes }
      await writePrivateFile(this.file, `${JSON.stringify(settings, null, 2)}\n`)
    }
    this.lastWrite = this.lastWrite.then(write, write)
    return this.lastWrite
  }
}
