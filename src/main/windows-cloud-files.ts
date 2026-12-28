import type { CloudFiles } from '../core/cloud-files'
import { downloadTimeout, NO_FILE_FROM_CLOUD } from './cloud-files'
import { runPowerShell, type RunPowerShell } from './powershell'

/**
 * `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, `…_RECALL_ON_OPEN` and `…_OFFLINE`: Windows knows the
 * name and the size, and somebody else has the bytes. OneDrive and iCloud mark their files so.
 */
const NOT_HERE = 0x40_0000 | 0x4_0000 | 0x1000
/** One line of the input is one list, and PowerShell does not read a very long one. */
const PATHS_IN_LINE = 200

const ASK_ATTRIBUTES = `
$input | ForEach-Object {
  foreach ($path in (ConvertFrom-Json $_)) {
    # Many times quicker than Get-Item, and a folder may have a hundred thousand files.
    try { [int][IO.File]::GetAttributes($path) } catch { 0 }
  }
}`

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
      const lines: string[] = []
      for (let from = 0; from < diskPaths.length; from += PATHS_IN_LINE) {
        lines.push(toAscii(JSON.stringify(diskPaths.slice(from, from + PATHS_IN_LINE))))
      }
      // Without an answer such a file still goes: Windows brings it as soon as the app reads it.
      const output = await run(ASK_ATTRIBUTES, { input: `${lines.join('\n')}\n` }).catch(() => '')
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

/** PowerShell takes its input in the code page of the system, and only ASCII is the same in all. */
function toAscii(json: string): string {
  return json.replace(/[^\0-\x7f]/g, (letter) => {
    return `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`
  })
}
