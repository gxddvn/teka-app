import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { beforeEach, describe, expect, test } from 'vitest'
import { prepareFolder } from '../core/prepare'
import { TempFolder } from '../core/temp-folder'
import { newJob, uploadPlan } from '../core/upload'
import { uploadRules } from '../core/upload-rules'
import { FakeTelegram } from '../testing/fake-telegram'
import { memoryRecord } from '../testing/memory-record'
import { describeQuarters, quartersBmp, withOrientation } from '../testing/picture'
import { memoryJournal } from '../testing/state'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { readBmp, type Pixels } from './bmp'
import { makePhotoPreview } from './photo-preview'
import { makePhotoPreviewOnWindows } from './photo-preview-windows'

const HEIC = join(import.meta.dirname, '../testing/fixtures/turned-wide-colours.heic')

/** How a preview is made on each system, and how a photo of another format gets into a test. */
const SYSTEMS = [
  {
    system: 'macOS',
    // `sips` is a part of macOS.
    isHere: process.platform === 'darwin',
    makePreview: makePhotoPreview,
    convert: async (from: string, format: string, to: string) => {
      await promisify(execFile)('/usr/bin/sips', ['-s', 'format', format, from, '--out', to])
    },
  },
  {
    system: 'Windows',
    // It brings everything along, so it can be checked on any system.
    isHere: true,
    makePreview: (path: string, _tempRoot: string, signal?: AbortSignal) =>
      makePhotoPreviewOnWindows(path, signal),
    convert: async (from: string, format: string, to: string) => {
      const file = await readFile(from)
      const { data, ...raw } = readBmp(file) ?? (await pixelsOf(file))
      // Nothing here can write a HEIC, so there is one ready.
      if (format === 'heic') await copyFile(HEIC, to)
      else
        await writeFile(
          to,
          await sharp(data, { raw })
            .toFormat(format as 'png')
            .toBuffer(),
        )
    },
  },
]

async function pixelsOf(picture: Buffer): Promise<Pixels> {
  const { data, info } = await sharp(picture)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, channels: 3, data }
}

const look = async (preview: Buffer | null) => {
  return preview && describeQuarters(await pixelsOf(preview))
}

async function setup(width = 400, height = 200) {
  const dir = await makeTempDir()
  await writeTree(dir, { 'temp/': '', 'root/': '', 'a.bmp': quartersBmp(width, height) })
  return { dir, temp: join(dir, 'temp'), source: join(dir, 'a.bmp') }
}

describe.each(SYSTEMS)('a preview on $system', ({ isHere, makePreview, convert }) => {
  beforeEach(({ skip }) => skip(!isHere))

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
    const { dir, temp, source } = await setup()
    const plain = join(dir, 'plain.jpg')
    await convert(source, 'jpeg', plain)
    const photo = join(dir, 'photo.jpg')
    const bytes = withOrientation(await readFile(plain), orientation)
    await writeFile(photo, bytes)
    const preview = await makePreview(photo, temp)
    await expect(look(preview)).resolves.toBe(seen)
    expect(preview?.includes('Exif')).toBe(false)
    expect((await readFile(photo)).equals(bytes)).toBe(true)
    await expect(readdir(temp)).resolves.toEqual([])
  })

  test('a turned HEIC from a phone comes out upright', async () => {
    const { dir, temp, source } = await setup()
    await convert(source, 'jpeg', join(dir, 'plain.jpg'))
    await writeFile(
      join(dir, 'turned.jpg'),
      withOrientation(await readFile(join(dir, 'plain.jpg')), 6),
    )
    await convert(join(dir, 'turned.jpg'), 'heic', join(dir, 'IMG_1.HEIC'))
    const preview = await makePreview(join(dir, 'IMG_1.HEIC'), temp)
    await expect(look(preview)).resolves.toBe('200x400 BR/WG')
  })

  test('wide colours and transparency look the same as in the photo', async () => {
    const { dir, temp } = await setup()
    const red = (await pixelsOf((await makePreview(HEIC, temp)) ?? Buffer.alloc(0))).data
    // The red quarter is the second one. Without its profile the red would be (234, 51, 35).
    const [r = 0, g = 255, b = 255] = red.subarray((50 * 200 + 150) * 3)
    expect(r).toBeGreaterThan(248)
    expect(Math.max(g, b)).toBeLessThan(12)

    const clear = { r: 255, g: 0, b: 0, alpha: 0 }
    const png = join(dir, 'clear.png')
    await sharp({ create: { width: 40, height: 40, channels: 4, background: clear } }).toFile(png)
    await expect(look(await makePreview(png, temp))).resolves.toBe('40x40 WW/WW')
  })

  test('a big photo gets smaller, a small one does not grow', async () => {
    const big = await setup(2600, 1300)
    await expect(look(await makePreview(big.source, big.temp))).resolves.toBe('1280x640 RG/BW')
    const small = await setup(60, 40)
    await expect(look(await makePreview(small.source, small.temp))).resolves.toBe('60x40 RG/BW')
  })

  test('there is none after a cancel', async () => {
    const { temp, source } = await setup()
    for (const photo of [source, HEIC]) {
      await expect(makePreview(photo, temp, AbortSignal.abort())).rejects.toThrow('aborted')
      const controller = new AbortController()
      setTimeout(() => controller.abort(), 1)
      await expect(makePreview(photo, temp, controller.signal)).rejects.toThrow('aborted')
    }
  })

  test('there is none for a damaged photo or a very long strip', async () => {
    const { dir, temp, source } = await setup()
    await writeFile(join(dir, 'broken.heic'), 'not a photo')
    await expect(makePreview(join(dir, 'broken.heic'), temp)).resolves.toBeNull()
    await expect(makePreview(join(dir, 'missing.jpg'), temp)).resolves.toBeNull()
    await convert(source, 'jpeg', join(dir, 'cut.jpg'))
    await writeFile(join(dir, 'cut.jpg'), (await readFile(join(dir, 'cut.jpg'))).subarray(0, 300))
    await expect(makePreview(join(dir, 'cut.jpg'), temp)).resolves.toBeNull()
    const strip = await setup(840, 40)
    await expect(makePreview(strip.source, strip.temp)).resolves.toBeNull()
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
        makePreview: (path, signal) => makePreview(path, temp, signal),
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
