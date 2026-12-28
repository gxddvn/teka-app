import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { runPowerShell } from '../main/powershell'
import { isWindows } from './windows'

/** The Terminal of a Mac runs zsh; the server that checks a pull request has no such shell. */
const SHELL = process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh'

/** Does what the owner does with a command from a message: opens the folder and pastes it there. */
export async function pasteInFolder(command: string, folder: string): Promise<void> {
  if (isWindows) {
    const script = `Set-Location -LiteralPath $env:TEKA_FOLDER;${command}`
    await runPowerShell(script, { env: { TEKA_FOLDER: folder } })
  } else await promisify(execFile)(SHELL, ['-c', command], { cwd: folder })
}
