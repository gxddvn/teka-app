import { expect, test } from 'vitest'
import { compareNames, isServiceFolder, isSystemJunk, isZipName, normalizeName } from './names'

test('one name in two Unicode forms becomes the same name', () => {
  const composed = 'Київ, йод, їжак'.normalize('NFC')
  const decomposed = composed.normalize('NFD')
  expect(decomposed).not.toBe(composed)
  expect(normalizeName(decomposed)).toBe(composed)
})

test('natural order: numbers by value, letters by the Ukrainian alphabet', () => {
  const names = ['10', 'їжак', '2', 'яма', 'Ґанок', 'гай', 'дім', '1', 'Фото 10', 'Фото 9']
  expect(names.sort(compareNames)).toEqual([
    '1',
    '2',
    '10',
    'гай',
    'Ґанок',
    'дім',
    'їжак',
    'Фото 9',
    'Фото 10',
    'яма',
  ])
})

test('names that look equal to the collator still have a fixed order', () => {
  expect(compareNames('01', '1')).toBe(-compareNames('1', '01'))
  expect(compareNames('01', '1')).not.toBe(0)
  expect(compareNames('a', 'a')).toBe(0)
})

test.each([
  ['.DS_Store', true],
  ['__MACOSX', true],
  ['._photo.jpg', true],
  ['Thumbs.db', true],
  ['THUMBS.DB', true],
  ['desktop.ini', true],
  ['.hidden', false],
  ['_notes', false],
  ['Thumbs.db.jpg', false],
])('isSystemJunk(%s) → %s', (name, expected) => {
  expect(isSystemJunk(name)).toBe(expected)
})

test.each([
  ['_temp', true],
  ['_Temp', true],
  ['_Архів', true],
  ['_архів', true],
  ['Архів', false],
  ['_temp2', false],
])('isServiceFolder(%s) → %s', (name, expected) => {
  expect(isServiceFolder(name)).toBe(expected)
})

test('isZipName ignores case', () => {
  expect(['a.zip', 'A.ZIP', 'zip', 'a.zip.txt'].map(isZipName)).toEqual([true, true, false, false])
})
