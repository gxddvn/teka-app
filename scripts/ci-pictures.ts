/**
 * Puts one small sheet with all the pictures of `walk-screens.ts` into notices of GitHub Actions,
 * in letters. The files of a run open only after signing in there, and notices are shown to all.
 *   node scripts/ci-pictures.ts <folder with the pictures> <number of the step, from 0>
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const [folder = '.', step = '0'] = process.argv.slice(2)
const NOTICES = 10
const NOTICE_SIZE = 3900
const WIDTH = 500
const COLUMNS = 4

const words = readFileSync(join(folder, 'words.json'), 'utf8')
const sheet = join(folder, 'sheet.avif')
if (!existsSync(sheet)) {
  const names = readdirSync(folder)
    .filter((name) => name.endsWith('.webp'))
    .sort()
  const small = await Promise.all(
    names.map((name) =>
      sharp(join(folder, name)).resize({ width: WIDTH }).toBuffer({ resolveWithObject: true }),
    ),
  )
  const height = Math.max(...small.map(({ info }) => info.height))
  const background = { r: 255, g: 255, b: 255 }
  const picture = await sharp({
    create: {
      width: WIDTH * COLUMNS,
      height: height * Math.ceil(names.length / COLUMNS),
      channels: 3,
      background,
    },
  })
    .composite(
      small.map(({ data }, index) => ({
        input: data,
        left: (index % COLUMNS) * WIDTH,
        top: Math.floor(index / COLUMNS) * height,
      })),
    )
    .avif({ quality: 45 })
    .toBuffer()
  writeFileSync(sheet, picture)
}

const letters = readFileSync(sheet).toString('base64')
const from = Number(step) * NOTICES
for (let index = from; index < from + NOTICES; index += 1) {
  const part = letters.slice(index * NOTICE_SIZE, (index + 1) * NOTICE_SIZE)
  if (part) console.log(`::notice title=Picture ${String(index).padStart(2, '0')}::${part}`)
}
if (step === '0') {
  const { room, left, done } = JSON.parse(words) as Record<string, unknown>
  console.log(JSON.stringify({ room, left, done, letters: letters.length }))
}
