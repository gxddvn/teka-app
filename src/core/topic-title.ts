import { normalizeName } from './names'

/** Telegram allows 1–128 characters in a topic title. */
export const MAX_TITLE_LENGTH = 128

const graphemes = new Intl.Segmenter('uk', { granularity: 'grapheme' })

/** The form in which titles are compared: one Unicode form, no line breaks or outer spaces. */
export function cleanTitle(name: string): string {
  return (
    normalizeName(name)
      .replace(/\p{Cc}+/gu, ' ')
      .trim() || '_'
  )
}

export function shortenTitle(title: string, suffix = ''): string {
  return shortenText(title, MAX_TITLE_LENGTH, suffix)
}

/** Cuts a long text on a whole visible character, so an emoji or «й» never breaks in half. */
export function shortenText(text: string, maxLength: number, suffix = ''): string {
  if (text.length + suffix.length <= maxLength) return text + suffix
  const room = maxLength - suffix.length - 1
  let short = ''
  for (const { segment } of graphemes.segment(text)) {
    if (short.length + segment.length > room) break
    short += segment
  }
  return `${short.trimEnd()}…${suffix}`
}
