import type { CloudFiles } from '../core/cloud-files'
import { downloadTimeout, NO_FILE_FROM_CLOUD } from './cloud-files'
import { runPowerShell, type RunPowerShell } from './powershell'

/**
 * `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, `…_RECALL_ON_OPEN` and `…_OFFLINE`: Windows knows the
 * name and the size, and somebody else has the bytes. OneDrive and iCloud mark their files so.
 */
const NOT_HERE = 0x40_0000 | 0x4_0000 | 0x1000

/**
 * One big exchange and nothing but .NET inside: OneDrive may hold tens of thousands of such files,
 * and with lines, lists and the commands of PowerShell itself they took half a minute.
 */
const ASK_ATTRIBUTES = `
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
$marks = foreach ($path in [Text.Encoding]::Unicode.GetString($bytes).Split([char]0)) {
  try { [int][IO.File]::GetAttributes($path) } catch { 0 }
}
[Console]::Out.Write([string]::Join(' ', $marks))`

/**
 * Reads the whole file: Windows brings only the part that somebody asks for. Without `Get-FileHash`:
 * it lies in a module, which this PowerShell cannot load when a newer one has started the app.
 */
const READ_ALL = `
$ErrorActionPreference = 'Stop'
$file = [IO.File]::Open($env:TEKA_FILE, 'Open', 'Read', 'ReadWrite, Delete')
try { $file.CopyTo([IO.Stream]::Null) } finally { $file.Dispose() }`

/** Node does not show the attributes of a file, so PowerShell is asked, once for all files. */
export function windowsCloudFiles(run: RunPowerShell = runPowerShell): CloudFiles {
  return {
    find: async (diskPaths) => {
      // No name can have a zero in it. PowerShell reads its input in the code page of the system,
      // and only the letters of base64 are the same in all of them.
      const input = Buffer.from(diskPaths.join('\0'), 'utf16le').toString('base64')
      // Without an answer such a file still goes: Windows brings it as soon as the app reads it.
      const output = await run(ASK_ATTRIBUTES, { input }).catch(() => '')
      const attributes = output.trim().split(/\s+/).map(Number)
      if (attributes.length !== diskPaths.length) return new Set()
      return new Set(diskPaths.filter((_, index) => ((attributes[index] ?? 0) & NOT_HERE) !== 0))
    },
    /** In a program of its own: the read may hang and can only be ended together with it. */
    download: async (diskPath, size, signal) => {
      try {
        await run(READ_ALL, {
          env: { TEKA_FILE: diskPath },
          signal,
          timeout: downloadTimeout(size),
        })
      } catch {
        signal?.throwIfAborted()
        throw new Error(NO_FILE_FROM_CLOUD)
      }
    },
  }
}
