import { randomBytes } from 'node:crypto'
import { DoneFolder } from '../core/done-folder'
import { plannedTopics } from '../core/plan'
import { summarizePlan, summarizeSources, topicContents } from '../core/plan-summary'
import { prepareFolder, ReadOnlyFolderError, type PrepareDeps } from '../core/prepare'
import { checkRootFolder } from '../core/root-folder'
import { SignedOutError } from '../core/telegram'
import { clearUnpacked, TempFolder, type UnpackRecord } from '../core/temp-folder'
import type {
  FolderResult,
  PlannedMessage,
  PlannedSource,
  ScanWarning,
  TopicContents,
  TopicFile,
  UploadPlan,
  UploadReport,
  WorkProblem,
  WorkState,
} from '../core/types'
import {
  newJob,
  progressOf,
  refreshPlan,
  uploadPlan,
  type UploadDeps,
  type UploadJob,
} from '../core/upload'
import type { UploadRules } from '../core/upload-rules'
import type { AccountService } from './account-service'
import { Gate } from './gate'
import { UploadPace } from './upload-pace'

export interface WorkServiceDeps
  extends
    Pick<PrepareDeps, 'freeSpace'>,
    Pick<UploadDeps, 'makePreview' | 'makeThumbnail' | 'messageGap' | 'pause'> {
  account: Pick<AccountService, 'use'>
  currentFolder: () => Promise<FolderResult | null>
  rules: () => UploadRules
  record: UnpackRecord
  onChange: (state: WorkState) => void
  log: (line: string) => void
}

/** Everything that was made ready for the open folder. */
interface Prepared {
  plan: UploadPlan
  warnings: ScanWarning[]
  rules: UploadRules
  temp: TempFolder
  done: DoneFolder
}

/** The progress changes with every part of a file; the window does not need it that often. */
const REPORT_EVERY_MS = 150
/** Nobody reads further, and a topic may hold tens of thousands of files. */
const FILES_TO_SHOW = 500

/**
 * Leads the work from a folder to Telegram: unpacks and plans, waits for the owner's word, sends,
 * clears up. Only one thing goes on at a time, and the window hears about every step.
 */
export class WorkService {
  private current: WorkState = { step: 'idle', problem: null }
  private prepared: Prepared | null = null
  private job: UploadJob | null = null
  private readonly gate = new Gate()
  private running: { controller: AbortController; done: Promise<void> } | null = null
  /** Removing of unpacked files. Nothing new is unpacked until it is over. */
  private cleaning: Promise<void> = Promise.resolve()
  private timer: NodeJS.Timeout | null = null
  private isReported = true

  constructor(private readonly deps: WorkServiceDeps) {}

  state(): WorkState {
    return this.current
  }

  /** Files are being sent right now. */
  isMoving(): boolean {
    return this.current.step === 'moving'
  }

  /** Nothing goes on, and nothing lies unpacked. */
  isIdle(): boolean {
    return this.current.step === 'idle' && this.running === null
  }

  /** Removes what was left unpacked by a launch that ended suddenly. */
  start(): void {
    this.clean()
  }

  /** Unpacks the archives of the open folder and makes the plan. Sends nothing. */
  prepare(): void {
    if (this.running) return
    this.set({ step: 'preparing', progress: { archive: null, size: 0, bytesDone: 0 } })
    this.run((signal) => this.makePlan(signal))
  }

  /** Leaves the plan or the report, or stops the preparation. Never stops the sending. */
  async cancel(): Promise<void> {
    if (!this.isMoving()) await this.stop()
  }

  /** Sends the plan that is on the screen: exactly what the owner agreed to. */
  begin(chatId: number): void {
    if (this.running || this.current.step !== 'plan' || !this.prepared) return
    const { plan } = this.prepared
    if (plan.sources.length === 0) return
    this.job = newJob(chatId, plan)
    this.move(this.prepared, this.job)
  }

  /** Sends once more what has not got through. */
  retry(): void {
    if (this.running || this.current.step !== 'finished' || !this.prepared || !this.job) return
    this.move(this.prepared, this.job)
  }

  pause(): void {
    if (this.current.step !== 'moving') return
    this.gate.close()
    this.set({ ...this.current, isPaused: true })
  }

  resume(): void {
    if (this.current.step !== 'moving') return
    this.gate.open()
    this.set({ ...this.current, isPaused: false })
  }

  topicFiles(topicId: number): TopicContents | null {
    const topic = this.prepared && plannedTopics(this.prepared.plan)[topicId]
    return topic ? topicContents(topic, FILES_TO_SHOW) : null
  }

  /** Ends everything at once and clears up, for example because the window is being closed. */
  async stop(): Promise<void> {
    this.running?.controller.abort()
    await this.running?.done
    this.prepared = null
    this.job = null
    this.set({ step: 'idle', problem: null })
    this.clean()
    await this.cleaning
  }

  private run(work: (signal: AbortSignal) => Promise<void>): void {
    const controller = new AbortController()
    const done = work(controller.signal).finally(() => {
      this.running = null
    })
    this.running = { controller, done }
  }

  private clean(): void {
    this.cleaning = this.cleaning
      .then(() => clearUnpacked(this.deps.record))
      .catch((error: unknown) => console.error('Unpacked files were not removed', error))
  }

  private async makePlan(signal: AbortSignal): Promise<void> {
    const { currentFolder, freeSpace, record } = this.deps
    this.prepared = null
    this.job = null
    let folder: FolderResult | null = null
    try {
      await this.cleaning
      folder = await currentFolder()
      signal.throwIfAborted()
      if (!folder?.ok) return this.giveUp(folder?.problem ?? null)

      const rules = this.deps.rules()
      const temp = new TempFolder(folder.path, record)
      const onProgress: PrepareDeps['onProgress'] = (progress) =>
        this.set({ step: 'preparing', progress })
      const result = await prepareFolder(folder, { rules, temp, freeSpace, onProgress }, signal)
      signal.throwIfAborted()
      if (!result.ok) return this.set({ step: 'no-space', need: result.need, free: result.free })

      const { plan, warnings } = result
      this.prepared = { plan, warnings, rules, temp, done: new DoneFolder(folder.path) }
      this.set({ step: 'plan', plan: summarizePlan(plan, warnings, rules) })
    } catch (error) {
      if (signal.aborted) return
      this.clean()
      // The folder may have disappeared in the middle of the work.
      const now = folder && (await checkRootFolder(folder.path))
      if (now?.ok === false) return this.giveUp(now.problem)
      if (error instanceof ReadOnlyFolderError) return this.giveUp('read-only')
      console.error('The folder was not prepared', error)
      this.giveUp('failed')
    }
  }

  private giveUp(problem: WorkProblem | null): void {
    this.set({ step: 'idle', problem })
  }

  private move(prepared: Prepared, job: UploadJob): void {
    this.gate.open()
    this.set({
      step: 'moving',
      sources: summarizeSources(job.plan.sources),
      progress: progressOf(job),
      isPaused: false,
    })
    this.run((signal) => this.send(prepared, job, signal))
  }

  private async send(prepared: Prepared, job: UploadJob, signal: AbortSignal): Promise<void> {
    const { account, makePreview, makeThumbnail, messageGap, pause } = this.deps
    const pace = new UploadPace(this.deps.log)
    let report: UploadReport | null = null
    try {
      prepared.plan = job.plan = await refreshPlan(job, prepared.rules)
      await account.use(async (telegram) => {
        report = await uploadPlan(
          job,
          {
            telegram,
            finishSource: (source, sent) => finishSource(prepared, source, sent),
            passGate: (stop) => this.gate.pass(stop),
            randomIdFor: (message, part) => {
              pace.countMessage()
              return this.randomIdFor(message, part)
            },
            makePreview,
            makeThumbnail,
            onProgress: (progress) => {
              pace.note(progress)
              if (this.current.step === 'moving') this.set({ ...this.current, progress })
            },
            ...(messageGap === undefined ? {} : { messageGap }),
            ...(pause ? { pause } : {}),
          },
          signal,
        )
        // The account has to know about it too.
        if (report.stoppedBy === 'signed-out') throw new SignedOutError()
      })
    } catch (error) {
      if (signal.aborted) return
      if (!(error instanceof SignedOutError)) console.error('The upload has failed', error)
      // The account was signed out before the first request.
      else report ??= signedOutReport(job)
    }
    if (this.current.step !== 'moving') return
    const progress = { ...this.current.progress, current: null, wait: null }
    pace.finish(progress, report)
    const plan = summarizePlan(job.plan, prepared.warnings, prepared.rules)
    this.set({ step: 'finished', plan, progress, report })
  }

  private readonly randomIds = new WeakMap<PlannedMessage, Map<string, bigint>>()

  /**
   * A file keeps its number in every attempt: if it has arrived after all, Telegram will not take
   * it for the second time. A caption has to be sent anew, so its number is always new.
   */
  private randomIdFor(message: PlannedMessage, part: string): bigint {
    const fresh = randomBytes(8).readBigInt64LE()
    if (message.kind === 'caption') return fresh
    const ids = this.randomIds.get(message) ?? new Map<string, bigint>()
    this.randomIds.set(message, ids)
    const id = ids.get(part) ?? fresh
    ids.set(part, id)
    return id
  }

  private set(state: WorkState): void {
    const isUrgent =
      state.step !== this.current.step ||
      (state.step === 'moving' &&
        this.current.step === 'moving' &&
        state.isPaused !== this.current.isPaused)
    this.current = state
    if (isUrgent || !this.timer) this.tell()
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

/** The source leaves the root, and what was unpacked from it is not needed any more. */
async function finishSource(
  { temp, done }: Prepared,
  source: PlannedSource,
  sent: ReadonlySet<TopicFile>,
) {
  const outcome = await done.take(source, sent)
  if (outcome.moved && source.kind === 'archive') {
    await temp.remove(source.diskPath).catch((error: unknown) => {
      // The next launch will try again.
      console.error('Unpacked files were not removed', error)
    })
  }
  return outcome
}

function signedOutReport({ sent, withoutPreview, withoutCaption }: UploadJob): UploadReport {
  const sentFiles = sent.size
  return { sentFiles, failed: [], withoutPreview, withoutCaption, stoppedBy: 'signed-out' }
}
