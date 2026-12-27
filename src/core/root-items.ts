import { isServiceFolder, isSystemJunk } from './names'

/** Windows keeps these in the root of every disk, and a whole disk may be chosen as the folder. */
const WINDOWS_DISK_NAMES: ReadonlySet<string> = new Set([
  '$recycle.bin',
  'system volume information',
  'pagefile.sys',
  'swapfile.sys',
  'hiberfil.sys',
])

/** What lies in the chosen folder, but is not of the owner: it is never shown, sent or moved. */
export function isPassedOverInRoot(name: string, platform: string = process.platform): boolean {
  return (
    isSystemJunk(name) ||
    isServiceFolder(name) ||
    (platform === 'win32' && WINDOWS_DISK_NAMES.has(name.toLowerCase()))
  )
}
