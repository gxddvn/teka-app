import { expect, test } from 'vitest'
import { buildTopics } from './topics'
import type { RootArchive, ScannedFile } from './types'

const file = (path: string): ScannedFile => ({
  path: path.split('/'),
  diskPath: `/root/${path}`,
  size: 1,
  modifiedAt: 0,
})

const zip = (name: string, ...paths: string[]): RootArchive => ({
  name,
  diskPath: `/root/${name}`,
  files: paths.map((path) => ({ path: path.split('/'), size: 1, modifiedAt: 0, crc32: 7 })),
})

/** Topics as `title: folder/name, …`, so a rule fits on one line. */
function plan(paths: string[], archives: RootArchive[] = [], rootName = 'Корінь'): string[] {
  return buildTopics({ rootName, files: paths.map(file), archives }).map(
    ({ title, files }) =>
      `${title}: ${files.map(({ folder, name }) => [...folder, name].join('/')).join(', ')}`,
  )
}

test('9 folders in the root give 9 topics', () => {
  const folders = Array.from({ length: 9 }, (_, index) => `Папка ${index + 1}`)
  const topics = buildTopics({
    rootName: 'Корінь',
    files: folders.map((name) => file(`${name}/a.jpg`)),
    archives: [],
  })
  expect(topics.map(({ title }) => title)).toEqual(folders)
})

test.each<[rule: string, topics: string[], expected: string[]]>([
  [
    'deeper folders give no topics',
    plan(['Фото/a.jpg', 'Фото/2020/День/b.jpg']),
    ['Фото: a.jpg, 2020/День/b.jpg'],
  ],
  [
    'a ZIP behaves as if its content lay in the root',
    plan(['Фото/a.jpg'], [zip('x.zip', 'Відео/b.mov', 'Музика/c.mp3')]),
    ['Відео: b.mov', 'Музика: c.mp3', 'Фото: a.jpg'],
  ],
  [
    'one common folder in a ZIP: topics come from its subfolders',
    plan([], [zip('x.zip', 'Сімʼя/Фото/a.jpg', 'Сімʼя/Відео/2020/b.mov')]),
    ['Відео: 2020/b.mov', 'Фото: a.jpg'],
  ],
  [
    'only one common folder is taken off',
    plan([], [zip('x.zip', 'А/Б/В/a.jpg', 'А/Б/Г/b.jpg')]),
    ['Б: В/a.jpg, Г/b.jpg'],
  ],
  [
    'files directly in the common folder go to the topic of the ZIP',
    plan([], [zip('Сімʼя_2024.zip', 'Сімʼя/a.jpg', 'Сімʼя/Фото/b.jpg')]),
    ['Сімʼя_2024: a.jpg', 'Фото: b.jpg'],
  ],
  [
    'a file next to the folder means there is no common folder',
    plan([], [zip('x.zip', 'Сімʼя/Фото/a.jpg', 'b.txt')]),
    ['Сімʼя: Фото/a.jpg', 'x: b.txt'],
  ],
  [
    'loose files of the root go to the topic of the root folder',
    plan(['a.txt', 'Фото/b.jpg']),
    ['Корінь: a.txt', 'Фото: b.jpg'],
  ],
  [
    'loose files of a ZIP go to the topic of the ZIP',
    plan([], [zip('Документи.ZIP', 'a.pdf')]),
    ['Документи: a.pdf'],
  ],
  [
    'the same name in a folder and a ZIP is one topic',
    plan(['Фото/a.jpg'], [zip('x.zip', 'Фото/b.jpg', 'Відео/c.mov')]),
    ['Відео: c.mov', 'Фото: a.jpg, b.jpg'],
  ],
  [
    'the same name in two Unicode forms is one topic',
    plan(['Київ/a.jpg'.normalize('NFD')], [zip('x.zip', 'Київ/b.jpg'.normalize('NFC'), 'c.txt')]),
    ['Київ: a.jpg, b.jpg', 'x: c.txt'],
  ],
  ['no files, no topics', plan([], [zip('x.zip')]), []],
  [
    'topics go in natural order',
    plan(['10/a', '9/a', 'Б/a', 'А/a']),
    ['9: a', '10: a', 'А: a', 'Б: a'],
  ],
])('%s', (_rule, topics, expected) => {
  expect(topics).toEqual(expected)
})

test('long names are cut to 128 characters and stay different topics', () => {
  const long = 'ї'.repeat(200)
  const topics = buildTopics({
    rootName: 'Корінь',
    files: [file(`${long}1/a.jpg`), file(`${long}2/b.jpg`)],
    archives: [],
  })
  expect(topics.map(({ title }) => title.length)).toEqual([128, 128])
  expect(topics[0]?.title).not.toBe(topics[1]?.title)
  expect(topics[1]?.title.endsWith('… (2)')).toBe(true)
})

test('every file remembers where its bytes are', () => {
  const [topic] = buildTopics({
    rootName: 'Корінь',
    files: [file('Фото/a.jpg')],
    archives: [zip('x.zip', 'Сімʼя/Фото/2020/b.jpg')],
  })
  expect(topic?.files.map(({ source }) => source)).toEqual([
    { kind: 'disk', diskPath: '/root/Фото/a.jpg' },
    {
      kind: 'archive',
      archivePath: '/root/x.zip',
      path: ['Сімʼя', 'Фото', '2020', 'b.jpg'],
      crc32: 7,
    },
  ])
})
