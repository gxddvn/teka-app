/**
 * macOS may hand out names in decomposed Unicode, where «й» is «и» plus a mark.
 * Everything the app compares or shows goes through this function first;
 * the raw name is kept only for reading the file from disk.
 */
export function normalizeName(name: string): string {
  return name.normalize('NFC')
}

const collator = new Intl.Collator('uk', { numeric: true })

/** Natural order: «2» before «10». Never returns 0 for different names, so the order is stable. */
export function compareNames(a: string, b: string): number {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)
}

const JUNK_NAMES = new Set(['__macosx', '.ds_store', 'thumbs.db', 'desktop.ini'])

/** Files and folders that systems create for themselves; they are skipped at any level. */
export function isSystemJunk(name: string): boolean {
  return name.startsWith('._') || JUNK_NAMES.has(name.toLowerCase())
}

/** ZIP archives are unpacked here. */
export const TEMP_FOLDER = '_temp'
/** What is in Telegram already is moved here. */
export const DONE_FOLDER = '_done'
const SERVICE_NAMES = new Set([TEMP_FOLDER, DONE_FOLDER].map(toServiceKey))

/** The app's own folders in the root. Mac disks usually ignore case, so the check does too. */
export function isServiceFolder(name: string): boolean {
  return SERVICE_NAMES.has(toServiceKey(name))
}

function toServiceKey(name: string): string {
  return normalizeName(name).toLowerCase()
}

export function isZipName(name: string): boolean {
  return name.toLowerCase().endsWith('.zip')
}
