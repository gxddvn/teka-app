import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, test } from 'vitest'
import { prepareFolder } from '../core/prepare'
import { TempFolder } from '../core/temp-folder'
import { newJob, uploadPlan } from '../core/upload'
import { uploadRules } from '../core/upload-rules'
import { FakeTelegram } from '../testing/fake-telegram'
import { memoryRecord } from '../testing/memory-record'
import { describeQuarters, quartersBmp, withOrientation } from '../testing/picture'
import { memoryJournal } from '../testing/state'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { makePhotoPreview } from './photo-preview'

const run = promisify(execFile)
const convert = (from: string, format: string, to: string) =>
  run('/usr/bin/sips', ['-s', 'format', format, from, '--out', to])

async function setup(width = 400, height = 200) {
  const dir = await makeTempDir()
  await writeTree(dir, { 'temp/': '', 'root/': '', 'a.bmp': quartersBmp(width, height) })
  const temp = join(dir, 'temp')
  /** Turns a preview back into plain pixels. */
  const look = async (preview: Buffer | null) => {
    if (preview === null) return null
    await writeFile(join(dir, 'preview.jpg'), preview)
    await convert(join(dir, 'preview.jpg'), 'bmp', join(dir, 'preview.bmp'))
    return describeQuarters(await readFile(join(dir, 'preview.bmp')))
  }
  return { dir, temp, look, source: join(dir, 'a.bmp') }
}

// `sips` is a part of macOS; the check on GitHub runs on Linux.
describe.runIf(process.platform === 'darwin')('a preview made by macOS', () => {
  test.each([
    [1, '400x200 RG/BW'],
    [2, '400x200 GR/WB'],
    [3, '400x200 WB/GR'],
    [4, '400x200 BW/RG'],
    [5, '200x400 RB/GW'],
    [6, '200x400 BR/WG'],
    [7, '200x400 WG/BR'],
    [8, '200x400 GW/RB'],
  ])('is turned as the camera says: %i', async (orientation, seen) => {
    const { dir, temp, look, source } = await setup()
    const plain = join(dir, 'plain.jpg')
    await convert(source, 'jpeg', plain)
    const photo = join(dir, 'photo.jpg')
    const bytes = withOrientation(await readFile(plain), orientation)
    await writeFile(photo, bytes)
    const preview = await makePhotoPreview(photo, temp)
    await expect(look(preview)).resolves.toBe(seen)
    expect(preview?.includes('Exif')).toBe(false)
    expect((await readFile(photo)).equals(bytes)).toBe(true)
    await expect(readdir(temp)).resolves.toEqual([])
  })

  test('a turned HEIC from a phone comes out upright', async () => {
    const { dir, temp, look, source } = await setup()
    await convert(source, 'jpeg', join(dir, 'plain.jpg'))
    await writeFile(
      join(dir, 'turned.jpg'),
      withOrientation(await readFile(join(dir, 'plain.jpg')), 6),
    )
    await convert(join(dir, 'turned.jpg'), 'heic', join(dir, 'IMG_1.HEIC'))
    const preview = await makePhotoPreview(join(dir, 'IMG_1.HEIC'), temp)
    await expect(look(preview)).resolves.toBe('200x400 BR/WG')
  })

  test('a big photo gets smaller, a small one does not grow', async () => {
    const big = await setup(2600, 1300)
    await expect(big.look(await makePhotoPreview(big.source, big.temp))).resolves.toBe(
      '1280x640 RG/BW',
    )
    const small = await setup(60, 40)
    await expect(small.look(await makePhotoPreview(small.source, small.temp))).resolves.toBe(
      '60x40 RG/BW',
    )
  })

  test('there is none for a damaged photo or a very long strip', async () => {
    const { dir, temp } = await setup()
    await writeFile(join(dir, 'broken.heic'), 'not a photo')
    await expect(makePhotoPreview(join(dir, 'broken.heic'), temp)).resolves.toBeNull()
    await expect(makePhotoPreview(join(dir, 'missing.jpg'), temp)).resolves.toBeNull()
    const strip = await setup(840, 40)
    await expect(makePhotoPreview(strip.source, strip.temp)).resolves.toBeNull()
    await expect(readdir(temp)).resolves.toEqual([])
  })

  test('JPG, PNG and HEIC arrive as a pair: the picture and the untouched original', async () => {
    const { dir, temp, source } = await setup()
    const root = join(dir, 'root')
    await writeTree(root, { 'Фото/г.jpg': 'пошкоджене' })
    await convert(source, 'jpeg', join(root, 'Фото/а.jpg'))
    await convert(source, 'png', join(root, 'Фото/б.png'))
    await convert(source, 'heic', join(root, 'Фото/в.HEIC'))

    const telegram = new FakeTelegram()
    const chat = telegram.addChat()
    const prepared = await prepareFolder(
      { path: root, name: 'Архів' },
      {
        rules: uploadRules(),
        temp: new TempFolder(root, memoryRecord()),
        freeSpace: () => Promise.resolve(0),
      },
    )
    if (!prepared.ok) throw new Error('No space')
    const report = await uploadPlan(
      newJob(chat.id, prepared.plan),
      memoryJournal().begin(root, chat.id, prepared.plan.sources),
      {
        telegram,
        finishSource: () => Promise.resolve({ moved: true }),
        makePreview: (path, signal) => makePhotoPreview(path, temp, signal),
        makeThumbnail: () => Promise.resolve(null),
        partSize: uploadRules().partSize,
        describeParts: ({ name }) => ({ text: name, variants: [] }),
      },
      new AbortController().signal,
    )

    const messages = telegram.messagesIn(chat.id, 'Фото')
    expect(messages.map(({ kind, name }) => [kind, name])).toEqual([
      ['photo', 'preview.jpg'],
      ['document', 'а.jpg'],
      ['photo', 'preview.jpg'],
      ['document', 'б.png'],
      ['photo', 'preview.jpg'],
      ['document', 'в.HEIC'],
      ['document', 'г.jpg'],
    ])
    for (const { name = '', sha256 } of messages.filter(({ kind }) => kind === 'document')) {
      const onDisk = await readFile(join(root, 'Фото', name))
      expect(sha256).toBe(createHash('sha256').update(onDisk).digest('hex'))
    }
    expect(report).toMatchObject({ sentFiles: 4, withoutPreview: [['Фото', 'г.jpg']] })
  })
})
