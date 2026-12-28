import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { session, WebContentsView, type Session } from 'electron'
import { THUMBNAIL_SIDE } from './picture-limits'
import { denyPermissions, SECURE_WEB_PREFERENCES } from './security'

const PATIENCE_MS = 15_000

/** `.invalid` is nowhere on the internet, and only this file answers for it. */
const SITE = 'https://video.invalid/'
const HTML = '<!doctype html><video muted preload="auto" src="file"></video>'

/** Draws the frame a second after the beginning: many videos begin with a black one. */
const DRAW_FRAME = `new Promise((resolve, reject) => {
  const video = document.querySelector('video')
  const fail = () => reject(new Error('Chromium cannot play it'))
  const start = () => {
    if (!video.videoWidth) return fail()
    video.addEventListener('seeked', () => {
      const scale = Math.min(1, ${String(THUMBNAIL_SIDE)} / Math.max(video.videoWidth, video.videoHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
      const context = canvas.getContext('2d')
      context.imageSmoothingQuality = 'high'
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/png').split(',')[1])
    })
    video.currentTime = Math.min(1, video.duration / 2)
  }
  if (video.error) return fail()
  video.addEventListener('error', fail)
  if (video.readyState > 0) start()
  else video.addEventListener('loadedmetadata', start)
})`

/**
 * A frame of the video, drawn by Chromium out of sight: a PNG, or null when it cannot play it.
 * With the help of the video card it plays HEVC, which a phone records, without anything from
 * Microsoft Store. The page sees nothing on the disk but this video.
 */
export async function takeVideoFrame(videoPath: string): Promise<Buffer | null> {
  const id = String(++count)
  videos.set(id, videoPath)
  const { webContents: page } = new WebContentsView({
    webPreferences: {
      ...SECURE_WEB_PREFERENCES,
      session: openPlace(),
      backgroundThrottling: false,
    },
  })
  let timer: NodeJS.Timeout | undefined
  try {
    const take = async () => {
      await page.loadURL(`${SITE}${id}/`)
      return Buffer.from((await page.executeJavaScript(DRAW_FRAME)) as string, 'base64')
    }
    const patience = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PATIENCE_MS)
    })
    return await Promise.race([take(), patience])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    page.close()
    videos.delete(id)
  }
}

/** Videos that are being looked at, by the number in the address of their page. */
const videos = new Map<string, string>()
let count = 0
let place: Session | null = null

/** Apart from the page of the app, and nothing of it is written to the disk. */
function openPlace(): Session {
  if (place) return place
  place = session.fromPartition('video-frame', { cache: false })
  denyPermissions(place)
  place.protocol.handle('https', ({ url, headers }) => {
    const [, id = '', name] = /^https:\/\/video\.invalid\/(\d+)\/(file)?$/.exec(url) ?? []
    const path = videos.get(id)
    if (path === undefined) return Response.error()
    // The file may have just gone; the upload itself will say so.
    if (name) return sendRange(path, headers.get('range')).catch(() => Response.error())
    return new Response(HTML, { headers: { 'content-type': 'text/html' } })
  })
  return place
}

/** The index of a video often lies at its end, so the player jumps about the file. */
async function sendRange(path: string, range: string | null): Promise<Response> {
  const { size } = await stat(path)
  const [, from = '0', to = ''] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? []
  const start = Number(from)
  const end = to === '' ? size - 1 : Math.min(Number(to), size - 1)
  if (start > end) return new Response(null, { status: 416 })
  const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>
  return new Response(body, {
    status: range === null ? 200 : 206,
    headers: {
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'content-length': String(end - start + 1),
      ...(range === null
        ? {}
        : { 'content-range': `bytes ${String(start)}-${String(end)}/${String(size)}` }),
    },
  })
}
