import { expect, test } from 'vitest'
import { fileType, skipReason, uploadRules } from './upload-rules'

const MB = 1024 * 1024
const standard = uploadRules()
const premium = uploadRules({ premium: true })

test.each([
  ['a.jpg', 'photo'],
  ['a.JPEG', 'photo'],
  ['a.png', 'photo'],
  ['IMG_0001.HEIC', 'photo'],
  ['a.mp4', 'video'],
  ['a.MOV', 'video'],
  ['a.mkv', 'other'],
  ['a.gif', 'other'],
  ['a.pdf', 'other'],
  ['a.jpg.zip', 'other'],
  ['без розширення', 'other'],
  ['.jpg', 'other'],
  ['jpg', 'other'],
  ['a.', 'other'],
])('fileType(%s) → %s', (name, expected) => {
  expect(fileType({ name, size: 1 }, standard)).toBe(expected)
})

test.each([
  ['exactly at the limit', 2000 * MB, standard, 'video'],
  ['one byte over the limit', 2000 * MB + 1, standard, 'split'],
  ['the same file with Premium', 2000 * MB + 1, premium, 'video'],
  ['over the Premium limit', 4000 * MB + 1, premium, 'split'],
])('a big file: %s', (_case, size, rules, expected) => {
  expect(fileType({ name: 'a.mov', size }, rules)).toBe(expected)
  expect(rules.partSize).toBe(2000 * MB)
})

test('only an empty file is left out', () => {
  expect(skipReason(0)).toBe('empty')
  expect(skipReason(1)).toBeNull()
})
