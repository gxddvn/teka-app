import { extname } from 'node:path'
import { shortenText } from './topic-title'
import type { ArchivedFile } from './types'

/** Disks take names of up to 255 characters; a longer one from a ZIP is cut. */
const MAX_NAME_LENGTH = 200

/** What the disks of a system can take. */
interface DiskRules {
  /** The nearest name that a file may have there. */
  fit: (name: string) => string
  /** How much of `maxPath` a path takes. */
  measure: (path: string) => number
  maxPath: number
}

/** macOS refuses paths longer than 1024 bytes. */
const MAC: DiskRules = {
  fit: (name) => name,
  measure: (path) => Buffer.byteLength(path),
  maxPath: 1000,
}

/** Names of devices, which Windows sees even with an extension: «nul.txt» is not a file. */
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i

/**
 * Teka itself could go deeper, but Explorer and other programs open paths of up to 259 characters.
 * Some of them are left for « (2)» after a name.
 */
export const WINDOWS: DiskRules = {
  fit: (name) => {
    const clean = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]$/, '_')
    return DEVICE.test(clean) ? `_${clean}` : clean
  },
  measure: (path) => path.length,
  maxPath: 250,
}

const HERE = process.platform === 'win32' ? WINDOWS : MAC

/** A file has this name until all of it is unpacked. */
export const PART_NAME = '.teka-part'

/**
 * Chooses a place on the disk for every file of an archive, relative to the folder the archive is
 * unpacked to. Names stay as they are whenever the disk can take them. Files that the disk would
 * mix up, for example «Фото.jpg» and «фото.jpg», get different names. The real name goes to
 * Telegram in any case.
 */
export function layOutFiles(
  files: readonly ArchivedFile[],
  base: string,
  { fit, measure, maxPath }: DiskRules = HERE,
): string[] {
  const room = maxPath - measure(base)
  const folders = new Set<string>()
  const wanted = files.map(({ path }, index) => {
    const parts = path.map((name) => shorten(fit(name)))
    const place = parts.join('/')
    // Too deep: such a file lies next to the others under a short name.
    if (measure(place) > room) return [`${index + 1}${extension(parts.at(-1) ?? '')}`]
    for (let depth = 1; depth < parts.length; depth += 1) {
      folders.add(toDiskKey(parts.slice(0, depth).join('/')))
    }
    return parts
  })

  const taken = new Set([...folders, toDiskKey(PART_NAME)])
  return wanted.map((parts) => {
    let place = parts.join('/')
    for (let copy = 2; taken.has(toDiskKey(place)); copy += 1) place = withCopy(parts, copy)
    taken.add(toDiskKey(place))
    return place
  })
}

/** The name of the folder for an archive. On Windows it leaves more of the path to the files. */
export function folderName(title: string, rules: DiskRules = HERE): string {
  return shortenText(rules.fit(title), rules === WINDOWS ? 60 : MAX_NAME_LENGTH)
}

/** Equal for names that a disk of any system takes for the same one. */
function toDiskKey(path: string): string {
  return path.normalize('NFD').toLowerCase().toUpperCase().toLowerCase()
}

function shorten(name: string): string {
  return shortenText(name, MAX_NAME_LENGTH, name.length > MAX_NAME_LENGTH ? extension(name) : '')
}

function withCopy(parts: string[], copy: number): string {
  const name = parts.at(-1) ?? ''
  const end = extension(name)
  const start = end ? name.slice(0, -end.length) : name
  return [...parts.slice(0, -1), `${start} (${copy})${end}`].join('/')
}

function extension(name: string): string {
  return /^\.\w{1,10}$/.exec(extname(name))?.[0] ?? ''
}
