import { expect, test } from 'vitest'
import { buildSequence } from './sequence'
import type { TopicFile } from './types'
import { uploadRules } from './upload-rules'

const file = (path: string, diskPath = path): TopicFile => {
  const folder = path.split('/')
  const name = folder.pop() ?? ''
  return { folder, name, size: 1, modifiedAt: 0, source: { kind: 'disk', diskPath } }
}

const sequence = (files: TopicFile[]) =>
  buildSequence(files, uploadRules()).map((message) =>
    message.kind === 'caption' ? message.text : message.file.name,
  )

test('the example from plan v1', () => {
  const files = [
    file('2020/День народження/торт.jpg'),
    file('2020/літо.jpg'),
    file('обкладинка.jpg'),
  ]
  expect(sequence(files)).toEqual([
    'обкладинка.jpg',
    '📁 2020',
    'літо.jpg',
    '📁 2020 / День народження',
    'торт.jpg',
  ])
})

test('a folder that holds only folders gets no caption', () => {
  expect(sequence([file('2020/День/a.jpg'), file('2020/Ніч/b.jpg')])).toEqual([
    '📁 2020 / День',
    'a.jpg',
    '📁 2020 / Ніч',
    'b.jpg',
  ])
})

test('natural order for files and folders', () => {
  expect(sequence([file('10/a'), file('2/10.jpg'), file('2/9.jpg'), file('b'), file('a')])).toEqual(
    ['a', 'b', '📁 2', '9.jpg', '10.jpg', '📁 10', 'a'],
  )
})

test('a subfolder is finished before the next one starts', () => {
  expect(sequence([file('А/z'), file('Б/a'), file('А/В/b'), file('А/В/Г/c')])).toEqual([
    '📁 А',
    'z',
    '📁 А / В',
    'b',
    '📁 А / В / Г',
    'c',
    '📁 Б',
    'a',
  ])
})

test('the order does not depend on the order of the input', () => {
  const files = ['b/2', 'b/10', 'a', 'b/c/1', 'в', '01', '1'].map((path) => file(path))
  expect(sequence(files.toReversed())).toEqual(sequence(files))
})

test('files from a folder and a ZIP share one caption', () => {
  const messages = buildSequence(
    [file('2020/a.jpg', 'disk'), file('2020/a.jpg', 'zip')],
    uploadRules(),
  )
  expect(
    messages.map((message) => (message.kind === 'file' ? message.file.source : 'caption')),
  ).toEqual(['caption', { kind: 'disk', diskPath: 'disk' }, { kind: 'disk', diskPath: 'zip' }])
})

test('no files, no messages', () => {
  expect(buildSequence([], uploadRules())).toEqual([])
})
