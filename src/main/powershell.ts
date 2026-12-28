import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

export interface PowerShellOptions {
  /** Variables for the script. Text gets in only this way, so nothing in it can become a command. */
  env?: Record<string, string>
  /** What the script reads from `[Console]::In`. */
  input?: string
  signal?: AbortSignal | undefined
  timeout?: number
}

export type RunPowerShell = (script: string, options?: PowerShellOptions) => Promise<string>

/** Runs a script with the PowerShell that every Windows has, and gives what it has printed. */
export const runPowerShell: RunPowerShell = async (
  script,
  { env = {}, input = '', signal, timeout = 60_000 } = {},
) => {
  const system = process.env['SystemRoot'] ?? 'C:\\Windows'
  const running = promisify(execFile)(
    // The full path: a program with this name may lie in any folder.
    join(system, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    {
      env: { ...process.env, ...env },
      signal,
      timeout,
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
    },
  )
  // It may have ended before it has read everything.
  running.child.stdin?.on('error', () => undefined)
  running.child.stdin?.end(input)
  return (await running).stdout
}
