import { createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32 } from 'node:zlib'
import { openPromise, type Entry, type ZipFile } from 'yauzl'
import type { ArchivedFile } from './types'
import { entryPath } from './zip'

/** The bytes in the archive are not the ones that were packed. */
export class DamagedEntryError extends Error {
  constructor() {
    super('The file in the archive is damaged')
    this.name = 'DamagedEntryError'
  }
}

/** An open ZIP whose files are taken out one by one. */
export class ArchiveReader {
  private constructor(
    private readonly zip: ZipFile,
    private readonly entries: ReadonlyMap<string, Entry[]>,
  ) {}

  static async open(diskPath: string, signal?: AbortSignal): Promise<ArchiveReader> {
    const zip = await openPromise(diskPath, { decodeStrings: false, autoClose: false })
    try {
      const entries = new Map<string, Entry[]>()
      for await (const entry of zip.eachEntry()) {
        signal?.throwIfAborted()
        const key = entryPath(entry)?.join('/')
        if (key === undefined) continue
        const same = entries.get(key)
        if (same) same.push(entry)
        else entries.set(key, [entry])
      }
      return new ArchiveReader(zip, entries)
    } catch (error) {
      zip.close()
      throw error
    }
  }

  /** Writes the file to `target`. Damage throws, and `target` is left unfinished. */
  async extract(
    { path, size, crc32: planned }: ArchivedFile,
    target: string,
    { signal, onBytes }: { signal?: AbortSignal; onBytes?: (count: number) => void } = {},
  ): Promise<void> {
    const entry = this.entries
      .get(path.join('/'))
      ?.find((same) => same.uncompressedSize === size && same.crc32 === planned)
    // The archive is not the one that was listed.
    if (!entry) throw new DamagedEntryError()

    let checksum = 0
    const check = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        checksum = crc32(chunk, checksum)
        onBytes?.(chunk.length)
        done(null, chunk)
      },
    })
    const source = await this.zip.openReadStreamPromise(entry)
    await pipeline(source, check, createWriteStream(target), signal ? { signal } : {})
    // The library checks the size but not the content.
    if (checksum !== entry.crc32) throw new DamagedEntryError()
  }

  close(): void {
    this.zip.close()
  }
}
