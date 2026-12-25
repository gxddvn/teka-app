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
  expect(fileType(name, standard)).toBe(expected)
})

test.each([
  ['empty', 0, standard, 'empty'],
  ['one byte', 1, standard, null],
  ['exactly at the limit', 2000 * MB, standard, null],
  ['one byte over the limit', 2000 * MB + 1, standard, 'too-big'],
  ['the same file with Premium', 2000 * MB + 1, premium, null],
  ['over the Premium limit', 4000 * MB + 1, premium, 'too-big'],
])('skipReason: %s', (_case, size, rules, expected) => {
  expect(skipReason(size, rules)).toBe(expected)
})
