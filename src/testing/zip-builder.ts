import { crc32 } from 'node:zlib'

export interface ZipEntrySpec {
  /** A string is written as UTF-8; pass bytes for another encoding. */
  name: string | Buffer
  data?: string
  /** 0x800 marks the name as UTF-8, 0x1 marks the data as encrypted. */
  flags?: number
  /** 3 is Unix and Mac, 0 is Windows. */
  madeBy?: number
  method?: number
  /** Unix mode, for example 0o120777 for a symbolic link. */
  mode?: number
  extra?: Buffer
  /** Claims this size without having the data; past 4 GB it goes to a ZIP64 field. */
  claimedSize?: number
}

export interface ZipOptions {
  zip64?: boolean
  /** Lies about the number of entries, as the Mac archiver does past 65 535. */
  claimedCount?: number
}

export const UTF8_FLAG = 0x800
const MAX_32 = 0xffffffff

/** Builds a small ZIP by hand, because real writers cannot produce the odd ones we must survive. */
export function buildZip(entries: ZipEntrySpec[], options: ZipOptions = {}): Buffer {
  const body: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name)
    const data = Buffer.from(entry.data ?? '')
    const size = entry.claimedSize ?? data.length
    // Password protection puts 12 bytes in front of the data.
    const packedSize = (entry.flags ?? 0) & 1 ? size + 12 : size
    const isBig = size > MAX_32
    const zip64Extra = isBig ? extraField(0x0001, uint64(size), uint64(size)) : Buffer.alloc(0)
    const extra = Buffer.concat([zip64Extra, entry.extra ?? Buffer.alloc(0)])
    const shared = Buffer.concat([
      uint16(20, entry.flags ?? 0, entry.method ?? 0, 0, 0x5921),
      uint32(crc32(data), isBig ? MAX_32 : packedSize, isBig ? MAX_32 : size),
      uint16(name.length),
    ])
    const local = Buffer.concat([uint32(0x04034b50), shared, uint16(0), name, data])
    directory.push(
      uint32(0x02014b50),
      uint16(((entry.madeBy ?? 3) << 8) | 20),
      shared,
      uint16(extra.length, 0, 0, 0),
      uint32(((entry.mode ?? 0o100644) << 16) >>> 0, offset),
      name,
      extra,
    )
    body.push(local)
    offset += local.length
  }

  const list = Buffer.concat(directory)
  const count = options.claimedCount ?? entries.length
  const end = options.zip64
    ? Buffer.concat([
        uint32(0x06064b50),
        uint64(44),
        uint16(45, 45),
        uint32(0, 0),
        uint64(count),
        uint64(count),
        uint64(list.length),
        uint64(offset),
        uint32(0x07064b50, 0),
        uint64(offset + list.length),
        uint32(1),
        uint32(0x06054b50),
        uint16(0, 0, 0xffff, 0xffff),
        uint32(MAX_32, MAX_32),
        uint16(0),
      ])
    : Buffer.concat([
        uint32(0x06054b50),
        uint16(0, 0, count, count),
        uint32(list.length, offset),
        uint16(0),
      ])
  return Buffer.concat([...body, list, end])
}

export function extraField(id: number, ...parts: Buffer[]): Buffer {
  const data = Buffer.concat(parts)
  return Buffer.concat([uint16(id, data.length), data])
}

export function uint32(...values: number[]): Buffer {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => buffer.writeUInt32LE(value, index * 4))
  return buffer
}

function uint16(...values: number[]): Buffer {
  const buffer = Buffer.alloc(values.length * 2)
  values.forEach((value, index) => buffer.writeUInt16LE(value, index * 2))
  return buffer
}

function uint64(value: number): Buffer {
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64LE(BigInt(value))
  return buffer
}
