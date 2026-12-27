import { createHash } from 'node:crypto'
import { bytesContent } from './bytes-content'
import type { CloudFiles } from './cloud-files'
import type { FilePart } from './file-parts'
import { FileProblemError, openContent, readStamp } from './local-files'
import { Patience, waitFor, type PatienceDeps } from './patience'
import type { Telegram, UploadedFile, UploadOptions, VideoInfo } from './telegram'
import type { FileType, TopicFile, UploadWait } from './types'
import { readVideoInfo } from './video-info'

/** A file on the server that no message shows yet. */
export interface LoadedFile {
  original: UploadedFile
  /** Hash of the bytes that have gone to the server. */
  sha256: string
  /** Only for a photo; null when there is no picture of it. */
  preview: UploadedFile | null
  /** Only for a video that can be played in the chat. */
  video: { info: VideoInfo; thumbnail: Uint8Array | null } | null
}

/** What the time goes to. */
export type UploadPhase = 'preview' | 'upload' | 'gap' | 'send'

export interface FileLoaderDeps extends PatienceDeps {
  telegram: Pick<Telegram, 'upload'>
  /** Makes a small JPEG of a photo; null when that is not possible. */
  makePreview: (photoPath: string, signal: AbortSignal) => Promise<Uint8Array | null>
  /** Makes a tiny JPEG of a video; null when that is not possible. */
  makeThumbnail: (videoPath: string) => Promise<Uint8Array | null>
  /** Brings files that are only in iCloud. */
  cloud?: Pick<CloudFiles, 'download'> | undefined
  /** Resolves at once, or when the owner ends the pause. */
  passGate: () => Promise<void>
  /** How much of the file is on the server, whatever was said about it before. */
  onBytes: (file: TopicFile, bytes: number) => void
  /** So many bytes have just taken so many milliseconds. */
  onSpeed: (bytes: number, ms: number, file: TopicFile) => void
  onPhase: (phase: UploadPhase, ms: number) => void
}

/**
 * Puts files on the server, always one at a time. While the messages of one file wait for their
 * turn, the next file can be on its way already. Nobody sees a file before its message, so it does
 * no harm when the work ends in between.
 */
export class FileLoader {
  private readonly own = new AbortController()
  private readonly signal: AbortSignal
  private readonly patience: Patience
  private ahead: { file: TopicFile; loaded: Promise<LoadedFile> } | null = null
  /** Files that were only in iCloud and are on this Mac now. */
  private readonly brought = new Set<TopicFile>()

  constructor(
    private readonly deps: FileLoaderDeps,
    signal: AbortSignal,
  ) {
    this.signal = AbortSignal.any([signal, this.own.signal])
    this.patience = new Patience(deps, this.signal)
  }

  /** Any trouble with the file comes up when its turn comes, and not before. */
  loadAhead(file: TopicFile, type: FileType): void {
    if (this.ahead) return
    const loaded = this.loadNow(file, type, true)
    loaded.catch(() => undefined)
    this.ahead = { file, loaded }
  }

  load(file: TopicFile, type: FileType, needsPreview: boolean): Promise<LoadedFile> {
    const { ahead } = this
    if (ahead?.file !== file) return this.loadNow(file, type, needsPreview)
    this.ahead = null
    return ahead.loaded
  }

  /** Nobody needs the next file any more. Resolves when nothing reads it. */
  async stop(): Promise<void> {
    this.own.abort()
    const { ahead } = this
    this.ahead = null
    if (!ahead) return
    await ahead.loaded.catch(() => undefined)
    this.deps.onBytes(ahead.file, 0)
  }

  private async loadNow(
    file: TopicFile,
    type: FileType,
    needsPreview: boolean,
  ): Promise<LoadedFile> {
    await this.bringHere(file)
    const { diskPath } = file
    const preview = type === 'photo' && needsPreview ? await this.loadPreview(diskPath) : null
    const video = type === 'video' ? await this.timed('preview', () => this.look(diskPath)) : null
    return { ...(await this.loadBytes(file)), preview, video }
  }

  /**
   * Has to be done before anything looks into the file: such a read hangs until iCloud answers, and
   * nobody would know what the app is waiting for.
   */
  async bringHere(file: TopicFile): Promise<void> {
    const { ask, cloud, onWait, onTrouble, passGate } = this.deps
    if (!file.isInCloud || !cloud || this.brought.has(file)) return
    const { signal } = this
    const download = async (): Promise<boolean> => {
      await passGate()
      onWait({ reason: 'icloud', until: null })
      try {
        await cloud.download(file.diskPath, file.size, signal)
        return true
      } catch (error) {
        signal.throwIfAborted()
        // It may simply be gone.
        await readStamp(file.diskPath)
        onTrouble?.(error)
        return false
      } finally {
        onWait(null)
      }
    }
    if (!(await download())) {
      // Without the internet iCloud is not to blame. The other files wait for it in the same way.
      await this.patience.persist(() => ask(signal))
      if (!(await download())) throw new FileProblemError('not-downloaded')
    }
    this.brought.add(file)
  }

  /** Every attempt reads the file, or its piece, from the start, and hashes what it has read. */
  loadBytes(file: TopicFile, part?: FilePart): Promise<Pick<LoadedFile, 'original' | 'sha256'>> {
    const { telegram, onBytes, onSpeed, passGate } = this.deps
    const before = part?.offset ?? 0
    const attempt = async () => {
      onBytes(file, before)
      const content = await openContent(file, part)
      const hash = createHash('sha256')
      let last = { bytes: 0, at: performance.now() }
      const read = async (into: Uint8Array) => {
        const asked = performance.now()
        await passGate()
        // A pause says nothing about the network.
        last.at += performance.now() - asked
        const length = await content.read(into)
        hash.update(into.subarray(0, length))
        return length
      }
      const onProgress = (bytes: number) => {
        const now = performance.now()
        onSpeed(bytes - last.bytes, now - last.at, file)
        last = { bytes, at: now }
        onBytes(file, before + bytes)
        this.deps.onWait(null)
      }
      try {
        const options = { signal: this.signal, onProgress, ...this.showWaits() }
        const original = await telegram.upload({ ...content, read }, options)
        return { original, sha256: hash.digest('hex') }
      } finally {
        await content.close()
      }
    }
    return this.timed('upload', () => this.patience.persist(attempt)).finally(() =>
      this.deps.onWait(null),
    )
  }

  private async loadPreview(photoPath: string): Promise<UploadedFile | null> {
    const { signal } = this
    const picture = await this.timed('preview', () => this.deps.makePreview(photoPath, signal))
    if (picture === null) return null
    const upload = () =>
      this.deps.telegram.upload(bytesContent('preview.jpg', picture), {
        signal,
        ...this.showWaits(),
      })
    return this.timed('upload', () => this.patience.persist(upload)).finally(() =>
      this.deps.onWait(null),
    )
  }

  /** A problem with the file itself will come up when its bytes are read. */
  private async look(videoPath: string): Promise<LoadedFile['video']> {
    const info = await readVideoInfo(videoPath).catch(() => null)
    return info && { info, thumbnail: await this.deps.makeThumbnail(videoPath) }
  }

  /** During an upload the library waits by itself, and the owner has to see it. */
  private showWaits(): Pick<UploadOptions, 'onWait' | 'onConnection'> {
    const show = (wait: UploadWait | null) => this.deps.onWait(wait)
    return {
      onWait: (seconds) => show(waitFor('flood', seconds)),
      onConnection: (isLost) => show(isLost ? { reason: 'no-connection', until: null } : null),
    }
  }

  private async timed<T>(phase: UploadPhase, work: () => Promise<T>): Promise<T> {
    const start = performance.now()
    try {
      return await work()
    } finally {
      this.deps.onPhase(phase, performance.now() - start)
    }
  }
}
