import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, test } from 'vitest'
import { buildMovie } from '../testing/movie'
import { describeQuarters, quartersBmp } from '../testing/picture'
import { makeTempDir } from '../testing/temp-dir'
import { isWindows } from '../testing/windows'
import { readBmp } from './bmp'
import { makeVideoThumbnailOnWindows } from './video-thumbnail-windows'

async function quartersPng(width: number, height: number): Promise<Buffer> {
  const picture = readBmp(quartersBmp(width, height))
  if (!picture) throw new Error('No picture')
  const { data, ...raw } = picture
  return sharp(data, { raw }).png().toBuffer()
}

async function look(jpeg: Uint8Array | null): Promise<string | null> {
  if (!jpeg) return null
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true })
  return describeQuarters({ width: info.width, height: info.height, channels: 3, data })
}

test('the answer of Windows becomes a small JPEG', async () => {
  const png = (await quartersPng(640, 360)).toString('base64')
  const jpeg = await makeVideoThumbnailOnWindows('C:\\a.mp4', () => Promise.resolve(`${png}\r\n`))
  expect(jpeg?.[0]).toBe(0xff)
  await expect(look(jpeg)).resolves.toBe('320x180 RG/BW')
})

test('there is none when Windows refuses or answers with something else', async () => {
  const refuse = () => Promise.reject(new Error('0x8004B200'))
  await expect(makeVideoThumbnailOnWindows('C:\\a.mp4', refuse)).resolves.toBeNull()
  const chatter = () => Promise.resolve('Loading…')
  await expect(makeVideoThumbnailOnWindows('C:\\a.mp4', chatter)).resolves.toBeNull()
})

describe.runIf(isWindows)('with the real Windows', { timeout: 60_000 }, () => {
  // The check on GitHub has no codecs, so a photo stands in for a video: Explorer shows both alike.
  test('a picture comes from Explorer, whatever letters are in the name', async () => {
    const path = join(await makeTempDir(), "Дача [1] 'є'.png")
    await writeFile(path, await quartersPng(800, 400))
    await expect(look(await makeVideoThumbnailOnWindows(path))).resolves.toBe('320x160 RG/BW')
  })

  test('a video without a single frame has none, and its icon does not stand in for it', async () => {
    const path = join(await makeTempDir(), 'a.mp4')
    await writeFile(path, buildMovie())
    await expect(makeVideoThumbnailOnWindows(path)).resolves.toBeNull()
  })
})
