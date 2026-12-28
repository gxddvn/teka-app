/**
 * Shows the failures from the output of the checks as notices of GitHub Actions. The log itself is
 * only for those who are signed in there. GitHub takes ten notices from a step, 4 KB each.
 */
import { existsSync, readFileSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'

const NOTICES = 10
const NOTICE_SIZE = 3900
/** What says nothing about a failure: passed tests, warnings of Node, source code around a line. */
const NOISE = /✓|ExperimentalWarning|--trace-warnings|^\s*(?:\d+\||\|)|^\s*$|⎯⎯⎯/

const lines = process.argv
  .slice(2)
  .filter((file) => existsSync(file))
  .flatMap((file) => stripVTControlCharacters(readFileSync(file, 'utf8')).split(/\r?\n/))
  .map((line) => line.replace(/^\. [\w:]+: ?/, '').trimEnd())
  .filter((line) => !NOISE.test(line) && !line.startsWith('::'))

const notices: string[] = ['']
for (const line of lines) {
  // Two bytes for a Cyrillic letter, so the size is counted in bytes.
  const text = `${notices.at(-1) ?? ''}${line.slice(0, 300)}\n`
  if (Buffer.byteLength(text) <= NOTICE_SIZE) notices[notices.length - 1] = text
  else notices.push(`${line.slice(0, 300)}\n`)
}
for (const [index, text] of notices.slice(0, NOTICES).entries()) {
  const message = text.replaceAll('%', '%25').replaceAll('\n', '%0A')
  console.log(`::error title=Failures ${String(index + 1)}::${message}`)
}
