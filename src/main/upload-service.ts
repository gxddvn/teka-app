import { randomBytes } from 'node:crypto'
import type { FolderPlan } from '../core/plan-folder'
import { LocalFiles } from '../core/local-files'
import { SignedOutError } from '../core/telegram'
import type { UploadReport, UploadState } from '../core/types'
import { uploadPlan, type UploadDeps } from '../core/upload'
import type { AccountService } from './account-service'
import { UploadPace } from './upload-pace'

export interface UploadServiceDeps extends Pick<
  UploadDeps,
  'makePreview' | 'makeThumbnail' | 'pause'
> {
  account: Pick<AccountService, 'use'>
  /** The plan that is on the screen: exactly what the owner agreed to. */
  shownPlan: () => FolderPlan | null
  /** Where files from ZIP archives are unpacked for a moment. */
  tempRoot: string
  onChange: (state: UploadState) => void
  log: (line: string) => void
}

/** The progress changes with every part of a file; the window does not need it that often. */
const REPORT_EVERY_MS = 150

/** Runs one upload at a time and tells the window how it goes. */
export class UploadService {
  private current: UploadState = { step: 'idle' }
  private running: { controller: AbortController; done: Promise<void> } | null = null
  private timer: NodeJS.Timeout | null = null
  private isReported = true

  constructor(private readonly deps: UploadServiceDeps) {}

  state(): UploadState {
    return this.current
  }

  isRunning(): boolean {
    return this.running !== null
  }

  /** Does nothing without a plan or while another upload is running. */
  start(chatId: number): void {
    const plan = this.deps.shownPlan()?.plan
    if (this.running || !plan || plan.topics.length === 0) return
    const controller = new AbortController()
    const done = this.run({ chatId, plan }, controller.signal).finally(() => {
      this.running = null
    })
    this.running = { controller, done }
  }

  /** Ends the upload at once, for example because the window is being closed. */
  async stop(): Promise<void> {
    this.running?.controller.abort()
    await this.running?.done
  }

  /** The owner has read the report. */
  closeReport(): void {
    if (this.current.step === 'finished') this.set({ step: 'idle' })
  }

  private async run(job: Parameters<typeof uploadPlan>[0], signal: AbortSignal): Promise<void> {
    const { account, tempRoot, makePreview, makeThumbnail, pause } = this.deps
    const files = new LocalFiles(tempRoot)
    const pace = new UploadPace(this.deps.log)
    let report: UploadReport | null = null
    try {
      await account.use(async (telegram) => {
        report = await uploadPlan(
          job,
          {
            telegram,
            files,
            randomIdFor: () => {
              pace.countMessage()
              return randomBytes(8).readBigInt64LE()
            },
            makePreview,
            makeThumbnail,
            onProgress: (progress) => {
              pace.note(progress)
              this.set({ step: 'running', progress })
            },
            ...(pause ? { pause } : {}),
          },
          signal,
        )
        // The account has to know about it too.
        if (report.stoppedBy === 'signed-out') throw new SignedOutError()
      })
    } catch (error) {
      if (!signal.aborted && !(error instanceof SignedOutError)) {
        console.error('The upload has failed', error)
      }
    }
    await files.close().catch(() => undefined)

    const progress = this.current.step === 'running' ? this.current.progress : null
    if (progress) pace.finish(progress, report)
    this.set(
      signal.aborted || progress === null
        ? { step: 'idle' }
        : { step: 'finished', progress: { ...progress, current: null, wait: null }, report },
    )
  }

  private set(state: UploadState): void {
    const isNewStep = state.step !== this.current.step
    this.current = state
    if (isNewStep || !this.timer) this.tell()
    else this.isReported = false
  }

  private tell(): void {
    this.isReported = true
    this.deps.onChange(this.current)
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      if (!this.isReported) this.tell()
    }, REPORT_EVERY_MS)
  }
}
