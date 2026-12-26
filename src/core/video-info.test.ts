import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { buildMovie, type MovieSpec } from '../testing/movie'
import { makeTempDir } from '../testing/temp-dir'
import type { VideoInfo } from './telegram'
import { readVideoInfo } from './video-info'

async function read(bytes: Uint8Array | string) {
  const path = join(await makeTempDir(), 'a.mov')
  await writeFile(path, bytes)
  return readVideoInfo(path)
}

const USUAL: VideoInfo = { width: 1920, height: 1080, duration: 12.5, canStream: true }

test.each<[string, MovieSpec, VideoInfo | null]>([
  ['an ordinary video', {}, USUAL],
  ['one from a phone held upright', { turned: true }, { ...USUAL, width: 1080, height: 1920 }],
  ['one with the index at the end', { indexLast: true }, { ...USUAL, canStream: false }],
  ['one with 64-bit times', { long: true }, USUAL],
  ['one with sound only', { soundOnly: true }, null],
])('%s', async (_name, spec, info) => {
  await expect(read(buildMovie(spec))).resolves.toEqual(info)
})

test('data over 4 GB has its size in the next field', async () => {
  const movie = buildMovie({ indexLast: true })
  const at = movie.indexOf('mdat') - 4
  const index = movie.indexOf('moov') - 4
  const head = Buffer.alloc(16)
  head.writeUInt32BE(1, 0)
  head.write('mdat', 4)
  head.writeBigUInt64BE(BigInt(16 + 100), 8)
  const big = Buffer.concat([movie.subarray(0, at), head, Buffer.alloc(100), movie.subarray(index)])
  await expect(read(big)).resolves.toEqual({ ...USUAL, canStream: false })
})

test.each([
  ['an empty file', ''],
  ['a text', 'це не відео, а просто текст із назвою .mp4'],
  ['zeros', Buffer.alloc(500)],
  ['a video without an index', buildMovie({ indexLast: true }).subarray(0, 1500)],
  ['a video with a cut index', buildMovie({ indexLast: true }).subarray(0, -250)],
])('nothing to play in %s', async (_name, bytes) => {
  await expect(read(bytes)).resolves.toBeNull()
})
