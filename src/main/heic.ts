import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
import type { Pixels } from './bmp'

export interface HeicPicture extends Pixels {
  /** The ICC profile: phones save wide colours. Null for the usual ones. */
  profile: Uint8Array | null
}

/** Runs beside the app: a photo takes a second or two, and the window must not wait for it. */
const DECODER = `
const { parentPort, workerData } = require('node:worker_threads')
const library = require(workerData.library)
const pictures = new library.HeifDecoder().decode(workerData.file)
const picture = pictures.find((item) => item.is_primary()) ?? pictures[0]
if (!picture) throw new Error('No picture')
const width = picture.get_width()
const height = picture.get_height()
const handle = picture.handle.$$.ptr
const size = library._heif_image_handle_get_raw_color_profile_size(handle)
let profile = null
if (size > 0) {
  const at = library._malloc(size)
  const error = library._malloc(16)
  library._heif_image_handle_get_raw_color_profile(error, handle, at)
  profile = library.HEAPU8.slice(at, at + size)
}
const data = new Uint8ClampedArray(width * height * 4)
picture.display({ data, width, height }, (shown) => {
  if (!shown) throw new Error('The picture is damaged')
  parentPort.postMessage({ width, height, channels: 4, data: new Uint8Array(data.buffer), profile }, [data.buffer])
})
`

/** Decodes the main picture of a HEIC, turned as the camera says. Throws for a damaged one. */
export async function readHeic(file: Buffer, signal?: AbortSignal): Promise<HeicPicture> {
  signal?.throwIfAborted()
  const library = createRequire(import.meta.url).resolve('libheif-js/wasm-bundle')
  const worker = new Worker(DECODER, { eval: true, workerData: { library, file } })
  try {
    return await new Promise((resolve, reject) => {
      worker.once('message', resolve)
      worker.once('error', reject)
      worker.once('exit', () => reject(new Error('The decoder has stopped')))
      signal?.addEventListener('abort', () => reject(signal.reason as Error), { once: true })
    })
  } finally {
    await worker.terminate()
  }
}
