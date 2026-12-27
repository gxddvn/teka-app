import { readFile } from 'node:fs/promises'
import { crc32, deflateSync } from 'node:zlib'
import sharp, { type Sharp } from 'sharp'
import { readBmp } from './bmp'
import { readHeic } from './heic'
import { MAX_RATIO, MAX_SIDE, QUALITY } from './picture-limits'

// The photos of an archive go by once, so there is nothing to keep in memory.
sharp.cache(false)

/**
 * The same small JPEG that `photo-preview.ts` makes with the tools of macOS. Windows reads HEIC only
 * after a purchase in its store, so Teka brings the decoders along. The photo itself is only read.
 * Null when no preview is possible, for example for a damaged photo.
 */
export async function makePhotoPreviewOnWindows(
  photoPath: string,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  try {
    const photo = await open(await readFile(photoPath, { signal }), signal)
    const { width, height } = await photo.metadata()
    if (Math.max(width, height) > MAX_RATIO * Math.min(width, height)) return null
    const preview = await fit(photo.autoOrient())
      // A JPEG has no transparency, and macOS shows such places white.
      .flatten({ background: 'white' })
      .toColourspace('srgb')
      .jpeg({ quality: QUALITY })
      .toBuffer()
    signal?.throwIfAborted()
    return preview
  } catch {
    signal?.throwIfAborted()
    return null
  }
}

/** Never enlarges a small photo. */
function fit(photo: Sharp): Sharp {
  return photo.resize({
    width: MAX_SIDE,
    height: MAX_SIDE,
    fit: 'inside',
    withoutEnlargement: true,
  })
}

async function open(file: Buffer, signal?: AbortSignal): Promise<Sharp> {
  // Phones may leave small mistakes in a JPEG; only a cut off or broken one has no preview.
  const options = { failOn: 'truncated' } as const
  if (file.toString('latin1', 0, 2) === 'BM') {
    const picture = readBmp(file)
    if (!picture) throw new Error('An unknown kind of BMP')
    const { data, ...raw } = picture
    return sharp(data, { ...options, raw })
  }
  if (!isHeic(file)) return sharp(file, options)
  const { data, profile, ...raw } = await readHeic(file, signal)
  const picture = sharp(data, { raw })
  if (!profile) return picture
  // Colours can only be given to a picture that has them inside, for example to a PNG.
  const png = await fit(picture).png({ compressionLevel: 0 }).toBuffer()
  return sharp(withProfile(png, profile))
}

/** `ftyp` with a brand of HEVC pictures. AVIF looks the same, but `sharp` reads it itself. */
function isHeic(file: Buffer): boolean {
  if (file.toString('latin1', 4, 8) !== 'ftyp') return false
  const brands = file.toString('latin1', 8, Math.min(file.readUInt32BE(0), 256))
  return !brands.includes('avif') && /hei[cxms]|hev[cxms]|mif1|msf1/.test(brands)
}

const PNG_HEADER_END = 33

/** Puts an ICC profile into a PNG, right after its header. */
function withProfile(png: Buffer, profile: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from('iCCPp\0\0', 'latin1'), deflateSync(profile)])
  const head = Buffer.alloc(4)
  head.writeUInt32BE(body.length - 4)
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(body))
  return Buffer.concat([
    png.subarray(0, PNG_HEADER_END),
    head,
    body,
    tail,
    png.subarray(PNG_HEADER_END),
  ])
}
