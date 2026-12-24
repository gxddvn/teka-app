import { expect, test } from 'vitest'
import { buildPlan } from './plan'
import type { Topic, TopicFile } from './types'
import { uploadRules } from './upload-rules'

const rules = { ...uploadRules(), maxFileSize: 100 }

const file = (path: string, size = 10): TopicFile => {
  const folder = path.split('/')
  const name = folder.pop() ?? ''
  return { folder, name, size, modifiedAt: 0, source: { kind: 'disk', diskPath: path } }
}
const topic = (title: string, ...files: TopicFile[]): Topic => ({ title, files })

test.each<[what: string, files: TopicFile[], messages: number]>([
  ['a document is one message', [file('a.pdf')], 1],
  ['a video is one message', [file('a.mp4')], 1],
  ['a photo is a preview plus the original', [file('a.jpg')], 2],
  ['a caption is a message too', [file('2020/a.jpg')], 3],
  ['one caption per folder', [file('2020/a.pdf'), file('2020/b.pdf'), file('c.pdf')], 4],
  ['everything together', [file('a.jpg'), file('b.mov'), file('Р/c.heic'), file('Р/Д/d.txt')], 8],
])('messages: %s', (_what, files, messages) => {
  expect(buildPlan([topic('Т', ...files)], rules).topics[0]?.messageCount).toBe(messages)
})

test('a file over the limit is skipped with a reason and is not counted', () => {
  const big = file('відео/big.mov', 101)
  const plan = buildPlan([topic('Фото', file('a.jpg', 30), file('b.pdf', 20), big)], rules)
  expect(plan.topics).toHaveLength(1)
  expect(plan.topics[0]).toMatchObject({ title: 'Фото', fileCount: 2, size: 50, messageCount: 3 })
  expect(plan.skipped).toEqual([{ topic: 'Фото', file: big, reason: 'too-big' }])
})

test('an empty file is skipped with a reason', () => {
  const plan = buildPlan([topic('Фото', file('a.jpg'), file('empty.txt', 0))], rules)
  expect(plan.skipped).toMatchObject([{ file: { name: 'empty.txt' }, reason: 'empty' }])
})

test('a folder with only skipped files gets no caption', () => {
  const plan = buildPlan([topic('Фото', file('a.jpg'), file('2020/empty.txt', 0))], rules)
  expect(plan.topics[0]?.messages.map(({ kind }) => kind)).toEqual(['file'])
})

test('a topic with nothing to send is not created, its files stay in the skipped list', () => {
  const plan = buildPlan([topic('Порожнє', file('empty.txt', 0))], rules)
  expect(plan.topics).toEqual([])
  expect(plan.skipped).toHaveLength(1)
})

test('Premium lets the same file through', () => {
  const topics = [topic('Відео', file('a.mov', 3000 * 1024 * 1024))]
  expect(buildPlan(topics, uploadRules()).skipped).toHaveLength(1)
  expect(buildPlan(topics, uploadRules({ premium: true })).skipped).toHaveLength(0)
})
