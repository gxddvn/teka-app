import { expect, test } from 'vitest'
import { formatDuration } from './format'
import { en } from './texts/en'
import { uk } from './texts/uk'

/** `Intl` separates thousands with a non-breaking space; plain spaces read better in a test. */
const plain = (text: string) => text.replace(/\s/g, ' ')

test.each([
  [0, '0 Б', '0 B'],
  [999, '999 Б', '999 B'],
  [1000, '1 КБ', '1 KB'],
  [15_400, '15 КБ', '15 KB'],
  [999_999, '1 МБ', '1 MB'],
  [1_550_000, '1,6 МБ', '1.6 MB'],
  [5_600_000_000, '5,6 ГБ', '5.6 GB'],
  [2_097_152_000, '2,1 ГБ', '2.1 GB'],
  [1_200_000_000_000, '1,2 ТБ', '1.2 TB'],
  [12_345e12, '12 345 ТБ', '12,345 TB'],
])('a size of %i bytes → %s, %s', (bytes, ukrainian, english) => {
  expect(plain(uk.size(bytes))).toBe(ukrainian)
  expect(plain(en.size(bytes))).toBe(english)
})

test('thousands are written as everybody writes them', () => {
  expect(plain(uk.plan.files(12_345))).toBe('12 345 файлів')
  expect(en.plan.files(12_345)).toBe('12,345 files')
})

test.each([
  [0, '0:00'],
  [7, '0:07'],
  [75, '1:15'],
  [3599, '59:59'],
  [3600, '1:00:00'],
  [86_399, '23:59:59'],
])('formatDuration(%i) → %s', (seconds, expected) => {
  expect(formatDuration(seconds)).toBe(expected)
})

test.each([
  [0, 'менше хвилини', 'less than a minute'],
  [60, 'менше хвилини', 'less than a minute'],
  [61, 'приблизно 2 хв', 'about 2 min'],
  [3540, 'приблизно 59 хв', 'about 59 min'],
  [3541, 'приблизно 1 год', 'about 1 h'],
  [7700, 'приблизно 2 год 10 хв', 'about 2 h 10 min'],
  [86_340, 'приблизно 1 д', 'about 1 d'],
  [97_000, 'приблизно 1 д 3 год', 'about 1 d 3 h'],
])('%i seconds left → %s, %s', (secondsLeft, ukrainian, english) => {
  const pace = { bytesPerSecond: 0, secondsLeft }
  expect(uk.moving.pace(pace)).toBe(`0 Б/с, лишилося ${ukrainian}`)
  expect(en.moving.pace(pace)).toBe(`0 B/s, ${english} left`)
})
