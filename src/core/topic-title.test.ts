import { expect, test } from 'vitest'
import { cleanTitle, MAX_TITLE_LENGTH, shortenTitle } from './topic-title'

test.each([
  ['Київ'.normalize('NFD'), 'Київ'.normalize('NFC')],
  ['  Фото  ', 'Фото'],
  ['Icon\r', 'Icon'],
  ['два\nрядки', 'два рядки'],
  ['   ', '_'],
])('cleanTitle(%j) → %j', (name, expected) => {
  expect(cleanTitle(name)).toBe(expected)
})

test('128 characters fit as they are', () => {
  const title = 'ї'.repeat(MAX_TITLE_LENGTH)
  expect(shortenTitle(title)).toBe(title)
})

test('a longer title is cut and marked', () => {
  expect(shortenTitle('ї'.repeat(200))).toBe(`${'ї'.repeat(127)}…`)
})

test('a suffix fits into the limit too', () => {
  const title = shortenTitle('ї'.repeat(200), ' (2)')
  expect(title).toHaveLength(MAX_TITLE_LENGTH)
  expect(title.endsWith('ї… (2)')).toBe(true)
})

test('an emoji is never cut in half', () => {
  const family = '👨‍👩‍👧'
  const title = shortenTitle(`${'a'.repeat(125)}${family}${'b'.repeat(50)}`)
  expect(title).toBe(`${'a'.repeat(125)}…`)
})
