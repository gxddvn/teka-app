import { encode } from 'uqr'
import type { QrCode } from '../../core/types'

/** Phones need an empty frame around the code; the standard asks for four modules. */
const FRAME = 4

export function qrCode(text: string): QrCode {
  const { size, data } = encode(text, { ecc: 'M', border: FRAME })
  const path = data
    .flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('')
  return { size, path }
}
