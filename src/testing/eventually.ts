import { vi } from 'vitest'
import { isWindows } from './windows'

/**
 * Waits until the check passes. On Windows a new file may be held by an antivirus, and Teka itself
 * tries again for a second and a half, so the usual second is not enough there.
 */
export function eventually<T>(check: () => T | Promise<T>, { interval = 5 } = {}): Promise<T> {
  return vi.waitFor(check, { interval, timeout: isWindows ? 10_000 : 4_000 })
}
