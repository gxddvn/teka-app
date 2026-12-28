import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { LANGUAGES, type Language } from '../../shared/language'
import { TEXTS, type Texts } from '../../shared/texts'

interface LanguageChoice {
  language: Language
  change: (language: Language) => void
}

const LanguageContext = createContext<LanguageChoice>({ language: 'uk', change: () => undefined })

const textsIn = (language: Language) => TEXTS[window.teka.system][language]

/** Every text of the window, in the language that is chosen now. */
export function useTexts(): Texts {
  return textsIn(useContext(LanguageContext).language)
}

/** Shows nothing until main has told the language, or the window would begin in a wrong one. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language | null>(null)

  useEffect(() => {
    window.teka.language().then(setLanguage, () => setLanguage('en'))
  }, [])

  useEffect(() => {
    if (language) document.documentElement.lang = language
  }, [language])

  if (!language) return null
  const change = (next: Language) => {
    // Dialogs and notifications change first, so the app never speaks two languages at once.
    window.teka.setLanguage(next).then(
      () => setLanguage(next),
      () => undefined,
    )
  }
  return <LanguageContext value={{ language, change }}>{children}</LanguageContext>
}

/** Stands in the corner of every screen, also while files are being sent. */
export function LanguageSwitch() {
  const { language, change } = useContext(LanguageContext)
  return (
    <div className="language" role="group" aria-label={textsIn(language).language}>
      {LANGUAGES.map((name) => (
        <button
          key={name}
          type="button"
          lang={name}
          aria-pressed={name === language}
          onClick={() => change(name)}
        >
          {textsIn(name).languageName}
        </button>
      ))}
    </div>
  )
}
