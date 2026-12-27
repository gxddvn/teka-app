import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { stripJpeg } from './jpeg'

const run = promisify(execFile)

const SIPS = '/usr/bin/sips'
const SRGB_PROFILE = '/System/Library/ColorSync/Profiles/sRGB Profile.icc'
/** Telegram shows a compressed photo at this size. */
export const MAX_SIDE = 1280
/** Telegram refuses a photo that is longer than 20 of its widths. */
export const MAX_RATIO = 20
export const QUALITY = 85
const TIMEOUT_MS = 60_000

/** How to turn a picture for every EXIF orientation. `sips` does the last action first. */
const TURNS: Partial<Record<number, string[]>> = {
  2: ['--flip', 'horizontal'],
  3: ['--rotate', '180'],
  4: ['--flip', 'vertical'],
  5: ['--rotate', '270', '--flip', 'horizontal'],
  6: ['--rotate', '90'],
  7: ['--rotate', '90', '--flip', 'horizontal'],
  8: ['--rotate', '270'],
}

/**
 * Makes a small JPEG with the image tool of macOS, which reads HEIC too. The photo itself is
 * only read. Null when no preview is possible, for example for a damaged photo.
 */
export async function makePhotoPreview(
  photoPath: string,
  tempRoot: string,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  const dir = await mkdtemp(join(tempRoot, 'teka-preview-'))
  try {
    return await convert(photoPath, dir, signal)
  } catch {
    signal?.throwIfAborted()
    return null
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function convert(
  photoPath: string,
  dir: string,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  const sips = async (...args: string[]) => {
    const { stdout } = await run(SIPS, args, { timeout: TIMEOUT_MS, ...(signal ? { signal } : {}) })
    return stdout
  }
  const small = join(dir, 'small.jpg')
  const turned = join(dir, 'turned.jpg')

  const info = await sips('--getProperty', 'pixelWidth', '--getProperty', 'pixelHeight', photoPath)
  const sides = [...info.matchAll(/pixel(?:Width|Height): (\d+)/g)].map(([, side]) => Number(side))
  const longest = Math.max(...sides)
  if (sides.length !== 2 || longest > MAX_RATIO * Math.min(...sides)) return null

  const toJpeg = ['--setProperty', 'format', 'jpeg']
  const quality = ['--setProperty', 'formatOptions', String(QUALITY)]
  // Phones save wide colours, and Telegram would show them pale.
  const colours = ['--matchTo', SRGB_PROFILE]
  // The tool would also enlarge a small photo.
  const resize = longest > MAX_SIDE ? ['--resampleHeightWidthMax', String(MAX_SIDE)] : []
  await sips(...toJpeg, ...quality, ...colours, ...resize, photoPath, '--out', small)

  const first = stripJpeg(await readFile(small))
  const turn = first && TURNS[first.orientation]
  if (!turn) return first?.jpeg ?? null

  // The tool keeps the pixels as they are and only copies the note about the rotation.
  await writeFile(small, first.jpeg)
  await sips(...quality, ...turn, small, '--out', turned)
  return stripJpeg(await readFile(turned))?.jpeg ?? null
}
