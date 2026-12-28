import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { buildSources, type KnownTitles } from './sources'
import type { ScannedFile, Source, UnpackedArchive } from './types'

const ROOT = { path: '/root', name: 'Корінь' }

const file = (path: string, base = '/root'): ScannedFile => ({
  path: path.split('/').map((name) => name.normalize('NFC')),
  diskPath: `${base}/${path}`,
  size: 1,
  modifiedAt: 0,
})

const zip = (name: string, ...paths: string[]): UnpackedArchive => ({
  name,
  diskPath: `/root/${name}`,
  size: 10,
  modifiedAt: 5,
  files: paths.map((path) => file(path, `/root/_temp/${name}`)),
})

const build = (paths: string[], archives: UnpackedArchive[] = []) =>
  buildSources({ root: ROOT, files: paths.map((path) => file(path)), archives })

/** Sources as `name > title: folder/name, … | title: …`, so a rule fits on one line. */
function plan(paths: string[], archives: UnpackedArchive[] = []): string[] {
  return build(paths, archives).map(({ name, topics }) => {
    const list = topics.map(
      ({ title, files }) =>
        `${title}: ${files.map(({ folder, name: file }) => [...folder, file].join('/')).join(', ')}`,
    )
    return `${name} > ${list.join(' | ')}`
  })
}

test.each<[rule: string, sources: string[], expected: string[]]>([
  [
    'every folder of the root is one topic, deeper folders are not',
    plan(['Відео/b.mov', 'Фото/a.jpg', 'Фото/2020/День/b.jpg']),
    ['Відео > Відео: b.mov', 'Фото > Фото: a.jpg, 2020/День/b.jpg'],
  ],
  [
    'a ZIP: its own topic comes first, folders go below it',
    plan([], [zip('Сімʼя.zip', 'Весілля/a.jpg', 'Архіви/День/c.jpg', 'лист.pdf')]),
    ['Сімʼя.zip > Сімʼя: лист.pdf | Архіви: День/c.jpg | Весілля: a.jpg'],
  ],
  [
    'a ZIP with files only is one topic with its name',
    plan([], [zip('Документи.ZIP', 'a.pdf', 'b.pdf')]),
    ['Документи.ZIP > Документи: a.pdf, b.pdf'],
  ],
  [
    'a ZIP with folders only has no topic of its own',
    plan([], [zip('x.zip', '10/a', '9/b')]),
    ['x.zip > 9: b | 10: a'],
  ],
  [
    'archives go first, then folders, loose files of the root are the last',
    plan(['a.txt', 'Дача/b.jpg'], [zip('Я.zip', 'c.pdf')]),
    ['Я.zip > Я: c.pdf', 'Дача > Дача: b.jpg', 'Корінь > Корінь: a.txt'],
  ],
  [
    'one common folder in a ZIP is taken off',
    plan([], [zip('x.zip', 'Сімʼя/Фото/a.jpg', 'Сімʼя/Відео/2020/b.mov', 'Сімʼя/c.txt')]),
    ['x.zip > x: c.txt | Відео: 2020/b.mov | Фото: a.jpg'],
  ],
  [
    'only one common folder is taken off',
    plan([], [zip('x.zip', 'А/Б/В/a.jpg', 'А/Б/Г/b.jpg')]),
    ['x.zip > Б: В/a.jpg, Г/b.jpg'],
  ],
  [
    'a file next to the folder means there is no common folder',
    plan([], [zip('x.zip', 'Сімʼя/Фото/a.jpg', 'b.txt')]),
    ['x.zip > x: b.txt | Сімʼя: Фото/a.jpg'],
  ],
  [
    'a folder in the ZIP that is named like the ZIP shares its topic',
    plan([], [zip('Дача.zip', 'a.txt', 'Дача/b.jpg')]),
    ['Дача.zip > Дача: a.txt, b.jpg'],
  ],
  [
    'the same folder in two archives gives two topics',
    plan([], [zip('А.zip', 'Фото/a.jpg', 'Відео/b.mov'), zip('Б.zip', 'Фото/c.jpg', 'd.txt')]),
    ['А.zip > Відео: b.mov | Фото (А): a.jpg', 'Б.zip > Б: d.txt | Фото (Б): c.jpg'],
  ],
  [
    'a folder of the root keeps its name, the one from an archive gets a note',
    plan(['Фото/a.jpg'], [zip('А.zip', 'Фото/b.jpg', 'Інше/c.txt')]),
    ['А.zip > Інше: c.txt | Фото (А): b.jpg', 'Фото > Фото: a.jpg'],
  ],
  [
    'a folder and a ZIP with one name go to one topic, but leave the root apart',
    plan(['Дача/a.jpg'], [zip('Дача.zip', 'b.jpg')]),
    ['Дача.zip > Дача: b.jpg', 'Дача > Дача: a.jpg'],
  ],
  [
    'two Unicode forms of a name are one name',
    plan(['Київ/a.jpg'.normalize('NFD')], [zip('x.zip', 'Київ/b.jpg'.normalize('NFC'), 'c.txt')]),
    ['x.zip > x: c.txt | Київ (x): b.jpg', 'Київ > Київ: a.jpg'],
  ],
  ['no files, no sources', plan([], [zip('x.zip')]), []],
])('%s', (_rule, sources, expected) => {
  expect(sources).toEqual(expected)
})

test('long names are cut to 128 characters and stay different topics', () => {
  const long = 'ї'.repeat(200)
  const titles = build([`${long}1/a.jpg`, `${long}2/b.jpg`]).map(({ topics }) => topics[0]?.title)
  expect(titles.map((title) => title?.length)).toEqual([128, 128])
  expect(titles[0]).not.toBe(titles[1])
  expect(titles[1]?.endsWith('… (2)')).toBe(true)
})

test('a note with a very long archive name still fits', () => {
  const long = 'ї'.repeat(200)
  const sources = build(['Фото/a.jpg'], [zip(`${long}.zip`, 'Фото/b.jpg', 'c.txt', 'А/e')])
  const title = sources[0]?.topics.at(-1)?.title ?? ''
  expect(title).toBe(`Фото (${'ї'.repeat(39)}…)`)
})

test('a source and its files remember where they lie', () => {
  const folder = 'Київ'.normalize('NFD')
  const [archive, kyiv, loose] = build([`${folder}/2020/a.jpg`, 'b.txt'], [zip('x.zip', 'c.txt')])
  expect(archive).toMatchObject({ kind: 'archive', diskPath: '/root/x.zip', modifiedAt: 5 })
  expect(archive?.topics[0]?.files[0]?.diskPath).toBe('/root/_temp/x.zip/c.txt')
  expect(kyiv).toMatchObject({ kind: 'folder', name: 'Київ', diskPath: join('/root', folder) })
  expect(loose).toMatchObject({ kind: 'loose', name: 'Корінь', diskPath: '/root' })
})

describe('what stays the same from launch to launch', () => {
  test('a file is known by its place in the source, wherever the ZIP was unpacked', () => {
    const archive = zip('x.zip', 'Обгортка/Фото/a.jpg')
    const again = { ...archive, files: [file('Обгортка/Фото/a.jpg', '/root/_temp/x (2)')] }
    const places = (sources: Source[]) =>
      sources.flatMap(({ topics }) => topics.flatMap(({ files }) => files.map((f) => f.place)))
    expect(places(build([], [archive]))).toEqual(['Обгортка/Фото/a.jpg'])
    expect(places(build([], [again]))).toEqual(['Обгортка/Фото/a.jpg'])
    expect(places(build(['Дача/2020/b.jpg', 'c.txt']))).toEqual(['2020/b.jpg', 'c.txt'])
  })

  test('the same file twice in a ZIP is two files', () => {
    const [source] = build([], [zip('x.zip', 'a.txt', 'a.txt')])
    expect(source?.topics[0]?.files.map(({ place }) => place)).toEqual(['a.txt', 'a.txt//2'])
  })

  test('topics keep the titles they have in the group', () => {
    const both = build([], [zip('А.zip', 'Фото/1', '0'), zip('Б.zip', 'Фото/2', '0')])
    const titles = (sources: Source[]) =>
      sources.map(({ topics }) => topics.map(({ title }) => title))
    expect(titles(both)).toEqual([
      ['А', 'Фото (А)'],
      ['Б', 'Фото (Б)'],
    ])
    // The first archive has left, and a new folder has come.
    const known: KnownTitles = ({ name }, topic) =>
      both.find((source) => source.name === name)?.topics.find((t) => t.name === topic)?.title
    const rest = buildSources({
      root: ROOT,
      files: [file('Фото/3')],
      archives: [zip('Б.zip', 'Фото/2', '0')],
      titles: known,
    })
    expect(titles(rest)).toEqual([['Б', 'Фото (Б)'], ['Фото']])
  })
})
