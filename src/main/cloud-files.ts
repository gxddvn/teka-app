import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { CloudFiles } from '../core/cloud-files'

/** `SF_DATALESS` of macOS: the disk knows the name and the size, but holds no bytes. */
const DATALESS = 0x4000_0000
/** The list of arguments of a program is limited, and a path may take a kilobyte. */
const PATHS_AT_ONCE = 200
/** Without an answer for so long nobody is going to give one. */
const PATIENCE_MS = 5 * 60_000
/** Slower than this a big file would take days. */
const SLOWEST_BYTES_PER_MS = 50

/** The original error names the file, and it may get to the log. */
export const NO_FILE_FROM_CLOUD = 'The cloud has not given the file'

export function downloadTimeout(size: number): number {
  return PATIENCE_MS + Math.round(size / SLOWEST_BYTES_PER_MS)
}

export type RunProgram = (
  program: string,
  args: string[],
  options?: { signal?: AbortSignal | undefined; timeout?: number },
) => Promise<{ stdout: string }>

const runProgram: RunProgram = promisify(execFile)

/** Node does not show the flags of a file, so the tools of macOS are asked. */
export function macCloudFiles(run: RunProgram = runProgram): CloudFiles {
  const askFlags = async (paths: string[]): Promise<(number | null)[]> => {
    const { stdout } = await run('/usr/bin/stat', ['-f', '%f', ...paths])
    const flags = stdout.trim().split('\n').map(Number)
    if (flags.length !== paths.length) throw new Error('Not every file has an answer')
    return flags
  }
  return {
    find: async (diskPaths) => {
      const found = new Set<string>()
      for (let from = 0; from < diskPaths.length; from += PATHS_AT_ONCE) {
        const paths = diskPaths.slice(from, from + PATHS_AT_ONCE)
        // One file that has just disappeared must not hide the others.
        const flags = await askFlags(paths).catch(() =>
          Promise.all(paths.map((path) => askFlags([path]).then(([own]) => own ?? null, nobody))),
        )
        for (const [index, path] of paths.entries()) {
          if (((flags[index] ?? 0) & DATALESS) !== 0) found.add(path)
        }
      }
      return found
    },
    /**
     * Reads one byte, and macOS brings the whole file. In a program of its own: the read may hang
     * for minutes and can only be ended together with the one who waits for it.
     */
    download: async (diskPath, size, signal) => {
      const timeout = downloadTimeout(size)
      try {
        await run('/usr/bin/head', ['-c', '1', diskPath], { signal, timeout })
      } catch {
        signal?.throwIfAborted()
        throw new Error(NO_FILE_FROM_CLOUD)
      }
    },
  }
}

const nobody = () => null
