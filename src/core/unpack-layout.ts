import { extname } from 'node:path'
import { shortenText } from './topic-title'
import type { ArchivedFile } from './types'

/** Mac disks take names of up to 255 characters; a longer one from a ZIP is cut. */
const MAX_NAME_LENGTH = 200
/** macOS refuses paths longer than 1024 bytes. */
const MAX_PATH_BYTES = 1000

/** A file has this name until all of it is unpacked. */
export const PART_NAME = '.teka-part'

/**
 * Chooses a place on the disk for every file of an archive, relative to the folder the archive is
 * unpacked to. Names stay as they are whenever the disk can take them. Files that the disk would
 * mix up, for example «Фото.jpg» and «фото.jpg», get different names.
 */
export function layOutFiles(files: readonly ArchivedFile[], base: string): string[] {
  const room = MAX_PATH_BYTES - Buffer.byteLength(base)
  const folders = new Set<string>()
  const wanted = files.map(({ path }, index) => {
    const parts = path.map((name) => shorten(name))
    const place = parts.join('/')
    // Too deep: such a file lies next to the others under a short name.
    if (Buffer.byteLength(place) > room) return [`${index + 1}${extension(parts.at(-1) ?? '')}`]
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

/** Equal for names that a Mac disk takes for the same one. */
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
