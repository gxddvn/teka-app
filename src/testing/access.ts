import { execFile } from 'node:child_process'
import { chmod } from 'node:fs/promises'
import { promisify } from 'node:util'
import { onTestFinished } from 'vitest'

export const isWindows = process.platform === 'win32'

/**
 * What `stat` says of a file and of a folder that only this user may open. Windows has no such bits:
 * there the folder of the user keeps the others out.
 */
export const PRIVATE_FILE = isWindows ? 0o666 : 0o600
export const PRIVATE_FOLDER = isWindows ? 0o666 : 0o700

/** Everybody, in a Windows of any language. */
const EVERYBODY = '*S-1-1-0'
/** Listing a folder and reading a file; adding, changing and deleting. */
const RIGHTS = { reading: 'RD', changing: 'WD,AD,DC,DE' }
const MODES = { reading: 0o000, changing: 0o500 }

/** Takes a right away until the returned function gives it back, or until the end of the test. */
export async function forbid(
  what: keyof typeof RIGHTS,
  path: string,
): Promise<() => Promise<void>> {
  if (!isWindows) {
    await chmod(path, MODES[what])
    return () => chmod(path, 0o700)
  }
  const icacls = async (...args: string[]) => {
    await promisify(execFile)('icacls', [path, ...args])
  }
  let isForbidden = true
  const allow = async () => {
    if (isForbidden) await icacls('/remove:d', EVERYBODY)
    isForbidden = false
  }
  // Runs before the folder of the test is removed.
  onTestFinished(() => allow().catch(() => undefined))
  await icacls('/deny', `${EVERYBODY}:(OI)(CI)(${RIGHTS[what]})`)
  return allow
}
