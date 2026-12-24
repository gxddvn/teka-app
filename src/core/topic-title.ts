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

/** Cuts a long title on a whole visible character, so an emoji or «й» never breaks in half. */
export function shortenTitle(title: string, suffix = ''): string {
  if (title.length + suffix.length <= MAX_TITLE_LENGTH) return title + suffix
  const room = MAX_TITLE_LENGTH - suffix.length - 1
  let short = ''
  for (const { segment } of graphemes.segment(title)) {
    if (short.length + segment.length > room) break
    short += segment
  }
  return `${short.trimEnd()}…${suffix}`
}
