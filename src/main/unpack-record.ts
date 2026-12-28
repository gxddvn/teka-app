import { readFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, normalize } from 'node:path'
import { TEMP_FOLDER } from '../core/names'
import type { UnpackedFolder, UnpackRecord } from '../core/temp-folder'
import { writePrivateFile } from './write-file'

/**
 * The list of everything the app has unpacked, kept outside the folder of the owner. Files are
 * deleted by this list, so anything in it that the app could not have written is ignored.
 */
export class UnpackRecordFile implements UnpackRecord {
  constructor(private readonly file: string) {}

  async read(): Promise<UnpackedFolder[]> {
    let data: unknown
    try {
      data = JSON.parse(await readFile(this.file, 'utf8'))
    } catch {
      return []
    }
    return Array.isArray(data) ? data.filter(isUnpackedFolder) : []
  }

  async write(folders: UnpackedFolder[]): Promise<void> {
    await writePrivateFile(this.file, JSON.stringify(folders))
  }
}

function isUnpackedFolder(value: unknown): value is UnpackedFolder {
  const { path, files } = (value ?? {}) as Partial<Record<keyof UnpackedFolder, unknown>>
  return (
    typeof path === 'string' &&
    isAbsolute(path) &&
    normalize(path) === path &&
    basename(dirname(path)) === TEMP_FOLDER &&
    Array.isArray(files) &&
    files.every(isUnpackedFile)
  )
}

/** In Windows these lead to another folder, another disk or into the depth of a file. */
const FOREIGN = process.platform === 'win32' ? /[\\:]/ : /^$/

function isUnpackedFile(value: unknown): boolean {
  const { path, size, modifiedAt } = (value ?? {}) as Record<string, unknown>
  return (
    typeof path === 'string' &&
    !FOREIGN.test(path) &&
    path.split('/').every((name) => name !== '' && name !== '.' && name !== '..') &&
    typeof size === 'number' &&
    typeof modifiedAt === 'number'
  )
}
