import { expect, test } from 'vitest'
import { buildPlan, filesOf } from './plan'
import { summarizePlan, topicContents } from './plan-summary'
import type { Source, Topic, TopicFile } from './types'
import { uploadRules } from './upload-rules'

const rules = { ...uploadRules(), maxFileSize: 100, partSize: 50 }

const file = (path: string, size = 10): TopicFile => {
  const folder = path.split('/')
  const name = folder.pop() ?? ''
  return { folder, name, size, modifiedAt: 0, diskPath: path, place: path }
}
const topic = (title: string, ...files: TopicFile[]): Topic => ({ name: title, title, files })
const source = (name: string, ...topics: Topic[]): Source => ({
  kind: 'folder',
  name,
  diskPath: `/${name}`,
  size: 0,
  modifiedAt: 0,
  topics,
})

test('a file over the limit goes in pieces and leaves no gap', () => {
  const big = file('відео/big.mov', 101)
  const plan = buildPlan([source('Фото', topic('Фото', file('a.jpg', 30), big))], rules)
  expect(plan.sources).toMatchObject([
    { name: 'Фото', hasGaps: false, topics: [{ title: 'Фото', fileCount: 2, size: 131 }] },
  ])
  expect(plan.sources[0]?.topics[0]?.messages.at(-1)).toEqual({
    kind: 'file',
    file: big,
    type: 'split',
  })
  expect(plan.skipped).toEqual([])
  expect(summarizePlan(plan, [], rules).split).toEqual([
    { path: ['Фото', 'відео', 'big.mov'], size: 101, parts: 3 },
  ])
})

test('an empty file is skipped with a reason, but it is not a gap', () => {
  const files = [file('a.jpg'), file('empty.txt', 0)]
  const plan = buildPlan([source('Фото', topic('Фото', ...files))], rules)
  expect(plan.skipped).toMatchObject([{ file: { name: 'empty.txt' }, reason: 'empty' }])
  expect(plan.sources[0]?.hasGaps).toBe(false)
})

test('what could not be read is a gap too', () => {
  const sources = ['А', 'Б'].map((name) => source(name, topic(name, file('a.jpg'))))
  const plan = buildPlan(sources, rules, new Set(['Б']))
  expect(plan.sources.map(({ hasGaps }) => hasGaps)).toEqual([false, true])
})

test('a folder with only skipped files gets no caption', () => {
  const files = [file('a.jpg'), file('2020/empty.txt', 0)]
  const plan = buildPlan([source('Фото', topic('Фото', ...files))], rules)
  expect(plan.sources[0]?.topics[0]?.messages.map(({ kind }) => kind)).toEqual(['file'])
})

test('a topic or a source with nothing to send is not in the plan, its files are still named', () => {
  const plan = buildPlan(
    [
      source('А', topic('Порожнє', file('empty.txt', 0)), topic('Фото', file('a.jpg'))),
      source('Б', topic('Б', file('empty.txt', 0))),
    ],
    rules,
  )
  expect(plan.sources.map(({ topics }) => topics.map(({ title }) => title))).toEqual([['Фото']])
  expect(plan.skipped).toHaveLength(2)
})

test('topics are numbered through the whole plan', () => {
  const [a, b, c] = ['а', 'б', 'в'].map((title) => topic(title, file('a.jpg')))
  if (!a || !b || !c) throw new Error('No topics')
  const plan = buildPlan([source('1', a, b), source('2', c)], rules)
  expect(plan.sources.map(({ topics }) => topics.map(({ id }) => id))).toEqual([[0, 1], [2]])
})

test('Premium sends the same file as a whole', () => {
  const sources = [source('Відео', topic('Відео', file('a.mov', 3000 * 1024 * 1024)))]
  const typeWith = (premium: boolean) => {
    const plan = buildPlan(sources, uploadRules({ premium }))
    return plan.sources[0]?.topics[0]?.messages[0]
  }
  expect(typeWith(false)).toMatchObject({ type: 'split' })
  expect(typeWith(true)).toMatchObject({ type: 'video' })
})

test('a look inside a topic shows the first files in the order of the upload', () => {
  const files = [file('2020/в.jpg', 3), file('б.jpg', 2), file('а.jpg', 1)]
  const [planned] = buildPlan([source('Фото', topic('Фото', ...files))], rules).sources
  const [first] = planned?.topics ?? []
  if (!first) throw new Error('No topic')
  const sent = new Set(filesOf(first).filter(({ name }) => name === 'б.jpg'))
  expect(topicContents(first, 2, sent)).toEqual({
    files: [
      { folder: [], name: 'а.jpg', size: 1, isSent: false },
      { folder: [], name: 'б.jpg', size: 2, isSent: true },
    ],
    total: 3,
  })
})
