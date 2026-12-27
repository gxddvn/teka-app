/** One piece of a file that is too big for a single message. */
export interface FilePart {
  /** «відео.mov.002»: such files are put together by a plain `cat`, in the order of the names. */
  name: string
  /** Where it starts in the file. */
  offset: number
  size: number
}

const MIN_DIGITS = 3

export function countParts(size: number, partSize: number): number {
  return Math.ceil(size / partSize)
}

/** All of the same size, only the last one may be smaller. */
export function partSizes(size: number, partSize: number): number[] {
  const count = countParts(size, partSize)
  return Array.from({ length: count }, (_, index) => Math.min(partSize, size - index * partSize))
}

/** Gives the pieces their names and places. Together they are the whole file, byte for byte. */
export function nameParts(name: string, sizes: readonly number[]): FilePart[] {
  const digits = partDigits(sizes.length)
  let offset = 0
  return sizes.map((size, index) => {
    const part = { name: `${name}.${String(index + 1).padStart(digits, '0')}`, offset, size }
    offset += size
    return part
  })
}

/** As many digits in every name, or `.10` would come before `.9`. */
function partDigits(count: number): number {
  return Math.max(MIN_DIGITS, String(count).length)
}

/** The command that makes one file of the pieces in the current folder of a Mac or Linux. */
export function joinCommand(name: string, count: number): string {
  // A quote ends the text for the shell, so it stands outside of it: 'Сім'\''я.mov'. And a name
  // that begins with a dash would be taken for an option.
  const path = name.startsWith('-') ? `./${name}` : name
  const quoted = `'${path.replaceAll("'", String.raw`'\''`)}'`
  // Only digits, or «відео.mov.txt» next to the pieces would get into the file.
  return `cat ${quoted}.${'[0-9]'.repeat(partDigits(count))} > ${quoted}`
}

/**
 * The same for PowerShell, which every Windows has. `copy /b` would be shorter, but it takes the
 * pieces in the order of the disk, and that is the order of the names only on NTFS.
 */
export function joinCommandOnWindows(name: string, count: number): string {
  // No file on Windows can have these letters, so it was saved there without them.
  const saved = name.replaceAll(/[\\/:*?"<>|]/g, '_')
  // PowerShell ends the text at a curly quote too, and two of them in a row mean one.
  const quoted = `'${saved.replaceAll(/['‘’‚‛]/g, '$&$&')}'`
  const number = `{0:d${String(partDigits(count))}}`
  return [
    // .NET does not know in which folder PowerShell is.
    `$n=Join-Path $pwd.ProviderPath ${quoted}`,
    `$o=[IO.File]::Create($n)`,
    `1..${String(count)}|%{$i=[IO.File]::OpenRead($n+('.${number}' -f $_));$i.CopyTo($o);$i.Close()}`,
    `$o.Close()`,
  ].join(';')
}
