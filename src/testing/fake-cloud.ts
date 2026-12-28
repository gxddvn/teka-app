import { readFile, truncate, utimes, writeFile } from 'node:fs/promises'
import type { CloudFiles } from '../core/cloud-files'
import { allowHoles } from './windows'

/** A file that has left for the cloud keeps its size and date, as with iCloud. */
const DATE = new Date('2020-05-17T10:00:00Z')

/** Plays iCloud over real files of a test folder. */
export class FakeCloud implements CloudFiles {
  private readonly contents = new Map<string, Uint8Array>()
  /** Every file that was asked for, in order. */
  readonly asked: string[] = []
  isReachable = true

  /** Takes the bytes away and leaves a hole of the same size. */
  async takeAway(...diskPaths: string[]): Promise<void> {
    for (const path of diskPaths) {
      const content = await readFile(path)
      this.contents.set(path, content)
      await truncate(path, 0)
      await allowHoles(path)
      await truncate(path, content.length)
      await utimes(path, DATE, DATE)
    }
  }

  find = (diskPaths: string[]) =>
    Promise.resolve(new Set(diskPaths.filter((path) => this.contents.has(path))))

  download = async (diskPath: string, _size: number, signal?: AbortSignal): Promise<void> => {
    signal?.throwIfAborted()
    this.asked.push(diskPath)
    if (!this.isReachable) throw new Error('No answer from the cloud')
    await this.bring(diskPath)
  }

  async bring(diskPath: string): Promise<void> {
    const content = this.contents.get(diskPath)
    if (!content) return
    await writeFile(diskPath, content)
    await utimes(diskPath, DATE, DATE)
    this.contents.delete(diskPath)
  }
}
