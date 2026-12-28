import { LANGUAGES, type Language } from '../language'
import type { System } from '../system'
import { en } from './en'
import { enOnWindows } from './en-windows'
import type { OwnTexts, Texts } from './types'
import { uk } from './uk'
import { ukOnWindows } from './uk-windows'

export type { StopQuestion, Texts } from './types'

type Group = Readonly<Record<string, unknown>>

const isGroup = (value: unknown): value is Group =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function withOwn(texts: Texts, own: OwnTexts): Texts {
  const join = (all: Group, some: Group): Group => ({
    ...all,
    ...Object.fromEntries(
      Object.entries(some).map(([name, text]) => {
        const usual = all[name]
        return [name, isGroup(text) && isGroup(usual) ? join(usual, text) : text]
      }),
    ),
  })
  // The type of `own` allows only what has a place in the texts.
  return join(texts, own) as unknown as Texts
}

/** The only place that knows how a language looks. Another one needs its files and lines here. */
export const TEXTS: Readonly<Record<System, Readonly<Record<Language, Texts>>>> = {
  mac: { uk, en },
  windows: { uk: withOwn(uk, ukOnWindows), en: withOwn(en, enOnWindows) },
}

/**
 * The hint above the parts of a big file, and every look it may have had in an earlier launch: in
 * another language, or in the words of 1.0.0, which knew only the Mac. A hint that has already
 * arrived must not be sent for the second time. It is the same on every system, because anybody
 * in the group may put the file together.
 */
export function partsHint(language: Language, file: { name: string; size: number; parts: number }) {
  return {
    text: TEXTS.mac[language].inTopic.parts(file),
    variants: LANGUAGES.flatMap((name) => {
      const { parts, partsOfFirstVersion } = TEXTS.mac[name].inTopic
      return [parts(file), partsOfFirstVersion(file)]
    }),
  }
}
