import { isLanguage, type Language } from '../shared/language'
import type { System } from '../shared/system'
import { TEXTS, type Texts } from '../shared/texts'
import type { Log } from './log-file'
import type { SettingsStore } from './settings'

export interface LanguageServiceDeps {
  system: System
  settings: Pick<SettingsStore, 'read' | 'update'>
  /** Somebody has already used Teka on this Mac. */
  isSetUp: () => boolean
  /** Languages of the Mac, such as `uk-UA`, the main one first. */
  systemLanguages: () => string[]
  /** Called with the first language too. */
  onChange: (texts: Texts) => void
  log: Pick<Log, 'problem'>
}

/** Knows in which language the app talks to the owner right now. */
export class LanguageService {
  private language: Language = 'en'
  private started: Promise<void> | null = null

  constructor(private readonly deps: LanguageServiceDeps) {}

  /** Has to be called before the app writes anything to its data folder: it looks there at once. */
  start(): Promise<void> {
    return (this.started ??= this.choose())
  }

  texts(): Texts {
    return TEXTS[this.deps.system][this.language]
  }

  name(): Language {
    return this.language
  }

  async current(): Promise<Language> {
    await this.started
    return this.language
  }

  async change(language: Language): Promise<void> {
    await this.started
    this.use(language)
    await this.save(language)
  }

  private async choose(): Promise<void> {
    const { settings, isSetUp, systemLanguages } = this.deps
    const wasSetUp = isSetUp()
    const { language } = await settings.read()
    if (language !== null) return this.use(language)
    // Before there was a choice, Teka spoke only Ukrainian, and nobody asked it to stop.
    const first = wasSetUp ? 'uk' : systemLanguages()[0]?.split('-')[0]
    const chosen = isLanguage(first) ? first : 'en'
    this.use(chosen)
    // From now on this is somebody's choice, whatever becomes of the language of the Mac.
    await this.save(chosen)
  }

  private use(language: Language): void {
    this.language = language
    this.deps.onChange(this.texts())
  }

  /** The app speaks this language anyway; without the file only the next launch will not know. */
  private async save(language: Language): Promise<void> {
    await this.deps.settings
      .update({ language })
      .catch((error: unknown) => this.deps.log.problem('The language was not saved', error))
  }
}
