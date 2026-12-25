import type { FileContent } from '../core/telegram'

/** A file whose bytes are already in memory. */
export function bytesContent(name: string, bytes: Uint8Array): FileContent {
  let offset = 0
  return {
    name,
    size: bytes.length,
    read(into) {
      const chunk = bytes.subarray(offset, offset + into.length)
      into.set(chunk)
      offset += chunk.length
      return Promise.resolve(chunk.length)
    },
  }
}
