import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { whenFree } from '../core/held-files'

/** Writes aside and renames, so a crash never leaves half a file. Only this user can read it. */
export async function writePrivateFile(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const draft = `${file}.tmp`
  await writeFile(draft, data, { mode: 0o600 })
  await whenFree(() => rename(draft, file))
}
