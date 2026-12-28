/** What Teka runs on. Linux only runs the checks, and there Teka behaves as on a Mac. */
export type System = 'mac' | 'windows'

export function systemOf(platform: string): System {
  return platform === 'win32' ? 'windows' : 'mac'
}
