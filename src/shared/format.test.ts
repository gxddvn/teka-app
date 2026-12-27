import { expect, test } from 'vitest'
import { formatCount, formatDuration, formatSize, formatTimeLeft } from './format'

/** `Intl` separates thousands with a non-breaking space; plain spaces read better in a test. */
const plain = (text: string) => text.replace(/\s/g, ' ')

test.each([
  [0, '0 файлів'],
  [1, '1 файл'],
  [2, '2 файли'],
  [5, '5 файлів'],
  [11, '11 файлів'],
  [21, '21 файл'],
  [112, '112 файлів'],
  [12345, '12 345 файлів'],
])('formatCount(%i) → %s', (count, expected) => {
  expect(plain(formatCount(count, ['файл', 'файли', 'файлів']))).toBe(expected)
})

test.each([
  [0, '0 Б'],
  [999, '999 Б'],
  [1000, '1 КБ'],
  [15_400, '15 КБ'],
  [999_999, '1 МБ'],
  [1_550_000, '1,6 МБ'],
  [5_600_000_000, '5,6 ГБ'],
  [2_097_152_000, '2,1 ГБ'],
  [1_200_000_000_000, '1,2 ТБ'],
])('formatSize(%i) → %s', (bytes, expected) => {
  expect(plain(formatSize(bytes))).toBe(expected)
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
  [0, 'менше хвилини'],
  [60, 'менше хвилини'],
  [61, 'приблизно 2 хв'],
  [3540, 'приблизно 59 хв'],
  [3541, 'приблизно 1 год'],
  [7700, 'приблизно 2 год 10 хв'],
  [86_340, 'приблизно 1 д'],
  [97_000, 'приблизно 1 д 3 год'],
])('formatTimeLeft(%i) → %s', (seconds, expected) => {
  expect(formatTimeLeft(seconds)).toBe(expected)
})
