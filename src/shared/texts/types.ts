import type { uk } from './uk'

/** The same shape with any words in it. The number of lines in a list stays. */
type AnyWords<T> = T extends string
  ? string
  : T extends (...args: infer Args) => string
    ? (...args: Args) => string
    : { readonly [Key in keyof T]: AnyWords<T[Key]> }

/** A language that lacks a text, or has one too many, does not compile. */
export type Texts = AnyWords<typeof uk>

/** Only the texts that are not the same somewhere else, each at its place. */
export type OwnTexts<T = Texts> = T extends
  string | readonly unknown[] | ((...args: never[]) => string)
  ? T
  : { readonly [Key in keyof T]?: OwnTexts<T[Key]> }

/** Asked before the sending is stopped. */
export interface StopQuestion {
  question: string
  detail: string
  keep: string
  stop: string
}
