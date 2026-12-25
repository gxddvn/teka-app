import { chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip } from '../testing/zip-builder'
import { planFolder } from './plan-folder'
import { summarizePlan } from './plan-summary'
import { uploadRules } from './upload-rules'

const rules = { ...uploadRules(), maxFileSize: 100 }

async function summary(root: string) {
  return summarizePlan(await planFolder({ path: root, name: 'Мій архів' }, rules), rules)
}

test('a real folder with everything at once', async () => {
  const root = await makeTempDir()
  await writeTree(root, {
    'Фото/обкладинка.jpg': 'x'.repeat(10),
    'Фото/2020/a.jpg': 'x'.repeat(20),
    'Фото/2020/День народження/b.heic': 'x'.repeat(30),
    'Відео/великий.mov': 'x'.repeat(101),
    'Відео/малий.mov': 'x'.repeat(5),
    'Порожня/': '',
    'нотатка.txt': 'x',
    'порожній.txt': '',
    '_Архів/Фото/старе.jpg': 'x',
    '_temp/x.jpg': 'x',
    'Сімʼя_2024.zip': buildZip([
      { name: 'Сімʼя/Фото/2020/c.jpg', data: 'x'.repeat(40) },
      { name: 'Сімʼя/Музика/пісня.mp3', data: 'x'.repeat(7) },
      { name: 'Сімʼя/лист.pdf', data: 'x'.repeat(3) },
      { name: '../evil.sh', data: 'x' },
    ]),
    'зламаний.zip': 'not a zip',
  })

  const plan = await summary(root)
  expect(plan.topics).toEqual([
    {
      title: 'Відео',
      fileCount: 1,
      size: 5,
      folders: [{ path: [], fileCount: 1, size: 5 }],
    },
    {
      title: 'Мій архів',
      fileCount: 1,
      size: 1,
      folders: [{ path: [], fileCount: 1, size: 1 }],
    },
    {
      title: 'Музика',
      fileCount: 1,
      size: 7,
      folders: [{ path: [], fileCount: 1, size: 7 }],
    },
    {
      title: 'Сімʼя_2024',
      fileCount: 1,
      size: 3,
      folders: [{ path: [], fileCount: 1, size: 3 }],
    },
    {
      title: 'Фото',
      fileCount: 4,
      size: 100,
      folders: [
        { path: [], fileCount: 1, size: 10 },
        { path: ['2020'], fileCount: 2, size: 60 },
        { path: ['2020', 'День народження'], fileCount: 1, size: 30 },
      ],
    },
  ])
  expect(plan).toMatchObject({ fileCount: 8, size: 116, messageCount: 14 })
  expect(plan.skipped).toEqual([
    { path: ['Відео', 'великий.mov'], size: 101, reason: 'too-big' },
    { path: ['Мій архів', 'порожній.txt'], size: 0, reason: 'empty' },
  ])
  expect(plan.warnings).toEqual([
    { path: ['зламаний.zip'], reason: 'zip-damaged' },
    { path: ['Сімʼя_2024.zip', '../evil.sh'], reason: 'zip-unsafe-path' },
  ])
})

test('an empty folder gives an empty plan', async () => {
  const plan = await summary(await makeTempDir())
  expect(plan).toMatchObject({ topics: [], skipped: [], warnings: [], fileCount: 0, size: 0 })
})

test('a closed folder does not stop the rest', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'А/a.txt': 'x', 'Б/b.txt': 'x' })
  await chmod(join(root, 'А'), 0o000)
  const plan = await summary(root)
  expect(plan.topics.map(({ title }) => title)).toEqual(['Б'])
  expect(plan.warnings).toEqual([{ path: ['А'], reason: 'no-access' }])
})
