import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export const isWindows = process.platform === 'win32'

/** Lets a hole in this file take no space. Disks of a Mac do so for every file. */
export async function allowHoles(path: string): Promise<void> {
  if (isWindows) await promisify(execFile)('fsutil', ['sparse', 'setflag', path])
}
