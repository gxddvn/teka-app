import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const PROGRAM = 'Contents/MacOS/Electron'

/**
 * A copy of Electron that macOS never shows in the Dock. The app can only ask for that when it is
 * already running, and by then its icon has jumped in front of the owner.
 */
export function quietElectron(): string {
  const dist = join(dirname(createRequire(import.meta.url).resolve('electron')), 'dist')
  const version = readFileSync(join(dist, 'version'), 'utf8').trim()
  const home = resolve('node_modules/.cache/quiet-electron')
  const ready = join(home, version)
  if (!existsSync(ready)) {
    mkdirSync(home, { recursive: true })
    const draft = mkdtempSync(join(home, 'draft-'))
    const copy = join(draft, 'Electron.app')
    // `-c` shares the blocks on the disk, so 300 MB take no time and no space.
    execFileSync('cp', ['-cR', join(dist, 'Electron.app'), copy])
    const plist = join(copy, 'Contents/Info.plist')
    execFileSync('plutil', ['-replace', 'LSUIElement', '-bool', 'true', plist])
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', copy], { stdio: 'ignore' })
    try {
      renameSync(draft, ready)
    } catch (error) {
      // Another start was quicker; its copy is the same.
      rmSync(draft, { recursive: true })
      if (!existsSync(ready)) throw error
    }
  }
  return join(ready, 'Electron.app', PROGRAM)
}
