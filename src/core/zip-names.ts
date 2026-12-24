import { isUtf8 } from 'node:buffer'
import { crc32 } from 'node:zlib'

/** The upper half of code page 866, which Windows uses for Cyrillic names in ZIP archives. */
const CP866_UPPER =
  'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмноп' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'рстуфхцчшщъыьэюяЁёЄєЇїЎў°∙·√№¤■\u00a0'

const UTF8_FLAG = 0x800
const UNICODE_PATH_FIELD = 0x7075
const MADE_ON_UNIX = [3, 19]

export interface RawEntryName {
  fileNameRaw: Buffer
  generalPurposeBitFlag: number
  versionMadeBy: number
  extraFields: { id: number; data: Buffer }[]
}

/**
 * ZIP has no reliable mark for the encoding of a name. Mac writes UTF-8 without the UTF-8 flag,
 * Windows writes code page 866 without any mark, so the bytes themselves have to decide.
 */
export function decodeEntryName(entry: RawEntryName): string {
  const raw = entry.fileNameRaw
  if (entry.generalPurposeBitFlag & UTF8_FLAG) return raw.toString('utf8')

  const unicodeName = readUnicodePath(entry)
  if (unicodeName !== null) return unicodeName

  return looksLikeUtf8(raw, MADE_ON_UNIX.includes(entry.versionMadeBy >> 8))
    ? raw.toString('utf8')
    : decodeCp866(raw)
}

export function decodeCp866(raw: Buffer): string {
  let text = ''
  for (const byte of raw) {
    text += byte < 0x80 ? String.fromCharCode(byte) : CP866_UPPER.charAt(byte - 0x80)
  }
  return text
}

/** Info-ZIP keeps the UTF-8 name in an extra field, valid only for the exact raw name. */
function readUnicodePath(entry: RawEntryName): string | null {
  const field = entry.extraFields.find(({ id }) => id === UNICODE_PATH_FIELD)?.data
  if (!field || field.length < 6 || field.readUInt8(0) !== 1) return null
  if (field.readUInt32LE(1) !== crc32(entry.fileNameRaw)) return null
  return field.subarray(5).toString('utf8')
}

/**
 * A short CP866 name can be valid UTF-8 by accident: «яма» is one Hebrew letter.
 * Real UTF-8 Cyrillic always has bytes C2…DF, and in CP866 those are table borders,
 * which nobody has in a file name. On Mac and Linux valid UTF-8 is enough.
 */
function looksLikeUtf8(raw: Buffer, madeOnUnix: boolean): boolean {
  return isUtf8(raw) && (madeOnUnix || raw.some((byte) => byte >= 0xc2 && byte <= 0xdf))
}
