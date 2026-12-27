export interface MovieSpec {
  width?: number
  height?: number
  /** Seconds. */
  duration?: number
  /** Recorded with the phone held upright. */
  turned?: boolean
  /** The index lies at the end, as cameras write it. */
  indexLast?: boolean
  /** Longer than 32 bits can hold. */
  long?: boolean
  soundOnly?: boolean
}

/** A tiny MP4: a correct index and made-up data instead of the picture. */
export function buildMovie(spec: MovieSpec = {}): Buffer {
  const { width = 1920, height = 1080, duration = 12.5, long = false } = spec
  const sound = track('soun', 0, 0, false, long)
  const picture = track('vide', width, height, spec.turned ?? false, long)
  const index = box(
    'moov',
    movieHeader(duration, long),
    sound,
    ...(spec.soundOnly ? [] : [picture]),
  )
  const data = box('mdat', Buffer.alloc(2000, 7))
  const start = box('ftyp', Buffer.from('isom\0\0\0\0isom'))
  return Buffer.concat(spec.indexLast ? [start, data, index] : [start, index, data])
}

function movieHeader(duration: number, long: boolean): Buffer {
  const scale = 600
  const times = long
    ? [uint64(0), uint64(0), uint32(scale), uint64(duration * scale)]
    : [uint32(0), uint32(0), uint32(scale), uint32(duration * scale)]
  return box('mvhd', version(long), ...times, Buffer.alloc(80))
}

function track(kind: string, width: number, height: number, turned: boolean, long: boolean) {
  const times = Buffer.alloc(long ? 32 : 20)
  const one = 0x10000
  const matrix = turned
    ? [0, one, 0, -one, 0, 0, height * one, 0, 0x40000000]
    : [one, 0, 0, 0, one, 0, 0, 0, 0x40000000]
  return box(
    'trak',
    box(
      'tkhd',
      version(long),
      times,
      Buffer.alloc(16),
      uint32(...matrix),
      uint32(width * one, height * one),
    ),
    box('mdia', box('hdlr', version(false), uint32(0), Buffer.from(kind), Buffer.alloc(13))),
  )
}

function version(long: boolean): Buffer {
  return Buffer.from([long ? 1 : 0, 0, 0, 0])
}

function box(type: string, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content)
  return Buffer.concat([uint32(body.length + 8), Buffer.from(type), body])
}

function uint32(...values: number[]): Buffer {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => buffer.writeUInt32BE(value >>> 0, index * 4))
  return buffer
}

function uint64(value: number): Buffer {
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64BE(BigInt(value))
  return buffer
}
