/**
 * Windows does not let anybody move or delete a file that another program holds open. An antivirus
 * and the search look into every new file for a moment, so the first refusal means nothing yet.
 */
const HELD: ReadonlySet<string> = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'])
/** A second and a half in all: longer than that a file is held by a program the owner has opened. */
const WAITS_MS = [20, 50, 100, 200, 400, 800]

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** True when it may be another program that did not let move or delete something. */
export function isHeld(error: unknown, platform: string = process.platform): boolean {
  return platform === 'win32' && HELD.has((error as NodeJS.ErrnoException).code ?? '')
}

/** Moves or deletes something; on Windows tries again while another program may be holding it. */
export async function whenFree<T>(
  change: () => Promise<T>,
  { platform, wait = pause }: { platform?: string; wait?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (const ms of WAITS_MS) {
    try {
      return await change()
    } catch (error) {
      if (!isHeld(error, platform)) throw error
    }
    await wait(ms)
  }
  return change()
}
