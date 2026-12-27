import type { Language } from '../language'
import { en } from './en'
import type { Texts } from './types'
import { uk } from './uk'

export type { StopQuestion, Texts } from './types'

/** The only place that knows how a language looks. Another one needs a file and a line here. */
export const TEXTS: Readonly<Record<Language, Texts>> = { uk, en }
