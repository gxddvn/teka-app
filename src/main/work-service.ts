import { setTimeout as sleep } from 'node:timers/promises'
import { DoneFolder } from '../core/done-folder'
import { findNewcomers, listRoot } from '../core/newcomers'
import { plannedTopics } from '../core/plan'
import { summarizePlan, summarizeSources, topicContents } from '../core/plan-summary'
import { prepareFolder, ReadOnlyFolderError, type PrepareDeps } from '../core/prepare'
import { recallSent, type Recall } from '../core/recall'
import { comparePlan, findMissing, isGone } from '../core/resume'
import { checkRootFolder, readFolderStamp } from '../core/root-folder'
import { ConnectionLostError, SignedOutError } from '../core/telegram'
import { clearUnpacked, TempFolder, type UnpackRecord } from '../core/temp-folder'
import type {
  FolderResult,
  PlannedSource,
  PlanSummary,
  ScanWarning,
  TopicContents,
  TopicFile,
  UnfinishedUpload,
  UploadPlan,
  UploadReport,
  UploadStop,
  WorkProblem,
  WorkState,
} from '../core/types'
import {
  newJob,
  progressOf,
  refreshPlan,
  reportOf,
  uploadPlan,
  type UploadDeps,
  type UploadJob,
} from '../core/upload'
import type { KnownUpload, PlanChanges, UploadJournal } from '../core/upload-journal'
import type { UploadRules } from '../core/upload-rules'
import type { AccountService } from './account-service'
import { Gate } from './gate'
import type { Log } from './log-file'
import { describeError } from './safe-error'
import { UploadPace } from './upload-pace'

export interface WorkServiceDeps
  extends
    Pick<PrepareDeps, 'freeSpace' | 'cloud'>,
    Pick<UploadDeps, 'makePreview' | 'makeThumbnail' | 'describeParts' | 'messageGap' | 'pause'> {
  account: Pick<AccountService, 'use'>
  currentFolder: () => Promise<FolderResult | null>
  rules: () => UploadRules
  record: UnpackRecord
  /** Throws when the state of earlier uploads cannot be read: without it files would go twice. */
  journal: () => UploadJournal
  onChange: (state: WorkState) => void
  log: Log
}

/** Everything that was made ready for the open folder. */
interface Prepared {
  /** The path of the folder. */
  root: string
  /** Stays the same when the folder is renamed or moved. */
  rootStamp: string | null
  /** What stood right in the folder before the plan was made. */
  inRoot: string[]
  chatId: number
  /** Something in the plan is new to the owner. */
  hasNews: boolean
  /** How the folder differs from what an earlier upload has left. */
  changed: string[][]
  missing: string[][]
  plan: UploadPlan
  /** What Telegram has said about files that may be there already, in this very group. */
  recall: Recall
  /** Files that are in Telegram already, before anything is sent. */
  sent: ReadonlySet<TopicFile>
  warnings: ScanWarning[]
  rules: UploadRules
  temp: TempFolder
  done: DoneFolder
}

/** The progress changes with every part of a file; the window does not need it that often. */
const REPORT_EVERY_MS = 150
const NOTHING_DONE = { archive: null, size: 0, bytesDone: 0 }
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
  private again: (() => void) | null = null
  private readonly gate = new Gate()
  private isAsking = false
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

  /** The upload of the open folder that has not come to its end; null when there is none. */
  async unfinished(): Promise<UnfinishedUpload | null> {
    try {
      const folder = await this.deps.currentFolder()
      if (!folder?.ok || this.current.step !== 'idle') return null
      const journal = this.deps.journal()
      journal.follow(folder.path, await readFolderStamp(folder.path))
      await journal.forgetGone(folder.path, (source) => isGone(folder.path, source))
      return journal.unfinished(folder.path)
    } catch (error) {
      this.deps.log.problem('Nobody knows whether something is unfinished', error)
      return null
    }
  }

  /** Unpacks the archives of the open folder and makes the plan. Sends nothing. */
  prepare(chatId: number): void {
    if (this.running) return
    this.again = () => this.prepare(chatId)
    this.setPreparing()
    this.run(async (signal) => {
      const plan = await this.makePlan(signal, () => chatId)
      if (plan) this.set({ step: 'plan', plan })
    })
  }

  /**
   * Goes on with the unfinished upload, in the same group. The owner has agreed to its plan, so
   * it is shown again only when there is something new in it.
   */
  goOn(): void {
    if (this.running) return
    this.again = () => this.goOn()
    this.setPreparing()
    this.run(async (signal) => {
      const findChat = (root: string) => this.deps.journal().unfinished(root)?.chatId ?? null
      const plan = await this.makePlan(signal, findChat)
      const { prepared } = this
      if (signal.aborted || !plan || !prepared) return
      if (prepared.hasNews || plan.sources.length === 0) return this.set({ step: 'plan', plan })
      await this.move(prepared, this.newJob(prepared, prepared.chatId, false), signal)
    })
  }

  /** Repeats the last preparation, for example after the owner has freed some space. */
  prepareAgain(): void {
    this.again?.()
  }

  private setPreparing(): void {
    this.set({ step: 'preparing', progress: { stage: 'scanning', ...NOTHING_DONE } })
  }

  /** Leaves the plan or the report, or stops the preparation. Never stops the sending. */
  async cancel(): Promise<void> {
    if (!this.isMoving()) await this.stop()
  }

  /**
   * Stops the sending when the owner is sure. What has got to Telegram stays there, everything else
   * stays in the folder, and the journal knows the difference: the rest can be sent at any time.
   */
  async abandon(isSure: () => Promise<boolean>): Promise<void> {
    if (!this.isMoving() || this.isAsking) return
    this.isAsking = true
    try {
      // It may come to its end while the owner thinks, and then there is a report to read.
      if ((await isSure()) && this.isMoving()) await this.stop()
    } finally {
      this.isAsking = false
    }
  }

  /**
   * Sends the plan that is on the screen: exactly what the owner agreed to. With `isAgain` also
   * what is in Telegram already.
   */
  begin(chatId: number, isAgain = false): void {
    if (this.running || this.current.step !== 'plan' || !this.prepared) return
    const { prepared } = this
    if (prepared.plan.sources.length === 0) return
    const job = this.newJob(prepared, chatId, isAgain)
    this.run((signal) => this.move(prepared, job, signal))
  }

  private newJob(prepared: Prepared, chatId: number, isAgain: boolean): UploadJob {
    const { root, plan } = prepared
    // What is known about one group says nothing about another one.
    const recall = chatId === prepared.chatId ? prepared.recall : NOTHING_RECALLED
    const sent = findSent(this.deps.journal().load(root, chatId), plan, recall)
    // What was deleted in Telegram goes in any case, or it would stay «sent» in the journal.
    const all = [...sent, ...recall.lost.keys()].map((file) => [file, null] as const)
    const changes: PlanChanges = isAgain
      ? { reset: new Map(all), isAgain }
      : { recalled: recall.recalled, reset: recall.lost }
    return (this.job = newJob(chatId, plan, isAgain ? [] : sent, changes))
  }

  /** Sends once more what has not got through. */
  retry(): void {
    if (this.running || this.current.step !== 'finished' || !this.prepared || !this.job) return
    const { prepared, job } = this
    this.run((signal) => this.move(prepared, job, signal))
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

  /** The folder with everything that has left for `_done` and everything that has stayed. */
  root(): string | null {
    return this.prepared?.root ?? null
  }

  topicFiles(topicId: number): TopicContents | null {
    const topic = this.prepared && plannedTopics(this.prepared.plan)[topicId]
    if (!topic || !this.prepared) return null
    return topicContents(topic, FILES_TO_SHOW, this.job?.sent ?? this.prepared.sent)
  }

  /** Ends everything at once and clears up. The journal keeps the place where it was. */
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
      .catch((error: unknown) => this.deps.log.problem('Unpacked files were not removed', error))
  }

  /**
   * Null when there is no plan, and then the state already says why. `findChat` gets the path of
   * the folder; without a group there is nothing to do.
   */
  private async makePlan(
    signal: AbortSignal,
    findChat: (root: string) => number | null,
  ): Promise<PlanSummary | null> {
    const { currentFolder, freeSpace, cloud, record } = this.deps
    this.prepared = null
    this.job = null
    let folder: FolderResult | null = null
    try {
      await this.cleaning
      folder = await currentFolder()
      signal.throwIfAborted()
      if (!folder?.ok) return this.giveUp(folder?.problem ?? null)
      if (!this.canRemember()) return this.giveUp('no-journal')
      const root = folder.path
      const rootStamp = await readFolderStamp(root)
      const inRoot = await listRoot(root)
      this.deps.journal().follow(root, rootStamp)
      const chatId = findChat(root)
      if (chatId === null) return this.giveUp(null)
      const known = this.deps.journal().load(root, chatId)

      const rules = this.deps.rules()
      const temp = new TempFolder(root, record)
      const onProgress: PrepareDeps['onProgress'] = (progress) =>
        this.set({ step: 'preparing', progress })
      const deps = { rules, temp, freeSpace, cloud, titles: known.titleOf, onProgress }
      const result = await prepareFolder(folder, deps, signal)
      signal.throwIfAborted()
      if (!result.ok) {
        const { need, free, cloudSize } = result
        this.set({ step: 'no-space', need, free, cloudSize })
        return null
      }

      const { plan, warnings } = result
      const { hasNews, changed } = comparePlan(known, plan.sources)
      const missing = await findMissing(root, known, plan)
      const recall = await this.recall(chatId, plan, known, signal)
      const sent = findSent(known, plan, recall)
      signal.throwIfAborted()
      // Nothing is left to finish: the owner took away what had not been sent.
      if (plan.sources.length === 0) this.deps.journal().begin(root, chatId, [], rootStamp)
      const done = new DoneFolder(root)
      const isRecalled = recall.recalled.size + recall.lost.size > 0
      const news = { hasNews: hasNews || isRecalled, changed, missing }
      const place = { root, rootStamp, inRoot, chatId }
      this.prepared = { ...place, ...news, plan, recall, sent, warnings, rules, temp, done }
      return summarizePlan(plan, warnings, rules, { sent, changed, missing })
    } catch (error) {
      if (signal.aborted) return null
      this.clean()
      // The folder may have disappeared in the middle of the work.
      const now = folder && (await checkRootFolder(folder.path))
      if (now?.ok === false) return this.giveUp(now.problem)
      if (error instanceof ReadOnlyFolderError) return this.giveUp('read-only')
      this.deps.log.problem('The folder was not prepared', error)
      const isUnanswered = error instanceof ConnectionLostError || error instanceof SignedOutError
      return this.giveUp(isUnanswered ? 'not-compared' : 'failed')
    }
  }

  /** Looks for files of the plan that are in the group already. Mostly there is nothing to ask. */
  private recall(
    chatId: number,
    plan: UploadPlan,
    known: KnownUpload,
    signal: AbortSignal,
  ): Promise<Recall> {
    const { account, journal, pause } = this.deps
    const compare = (size: number, bytesDone: number) =>
      this.set({
        step: 'preparing',
        progress: { stage: 'comparing', archive: null, size, bytesDone },
      })
    const deps: Parameters<typeof recallSent>[3] = {
      withTelegram: (work) => {
        compare(0, 0)
        return account.use(work)
      },
      journal: journal(),
      onProgress: compare,
      pause: pause ?? ((ms, stop) => sleep(ms, undefined, { signal: stop })),
    }
    return recallSent(chatId, plan.sources, known, deps, signal)
  }

  private canRemember(): boolean {
    try {
      this.deps.journal()
      return true
    } catch (error) {
      this.deps.log.problem('The state of the uploads was not opened', error)
      return false
    }
  }

  private giveUp(problem: WorkProblem | null): null {
    this.set({ step: 'idle', problem })
    return null
  }

  private async move(prepared: Prepared, job: UploadJob, signal: AbortSignal): Promise<void> {
    this.gate.open()
    this.set({
      step: 'moving',
      sources: summarizeSources(job.plan.sources, job.sent),
      progress: progressOf(job),
      isPaused: false,
    })
    await this.send(prepared, job, signal)
  }

  private async send(prepared: Prepared, job: UploadJob, signal: AbortSignal): Promise<void> {
    const { account, makePreview, makeThumbnail, describeParts, messageGap, pause, log } = this.deps
    const pace = new UploadPace((line) => log.note(line))
    let report: UploadReport | null = null
    let stoppedBy: UploadStop = 'signed-out'
    try {
      prepared.plan = job.plan = await refreshPlan(job, prepared.rules)
      signal.throwIfAborted()
      const left = job.plan.sources.filter((_source, index) => !job.outcomes[index]?.moved)
      const { root, rootStamp } = prepared
      const changes = job.changes ?? {}
      const record = this.deps.journal().begin(root, job.chatId, left, rootStamp, changes)
      // Another attempt goes on from what the journal knows by now.
      job.changes = null
      for (const file of record.files.keys()) if (record.isSent(file)) job.sent.add(file)
      await account.use(async (telegram) => {
        report = await uploadPlan(
          job,
          record,
          {
            telegram,
            finishSource: (source, sent) => finishSource(prepared, source, sent, log),
            passGate: (stop) => this.gate.pass(stop),
            onMessage: () => pace.countMessage(),
            onPhase: (phase, ms) => pace.countPhase(phase, ms),
            onTrouble: (error) => log.note(`Upload: ${describeError(error)}`),
            makePreview,
            makeThumbnail,
            cloud: this.deps.cloud,
            partSize: prepared.rules.partSize,
            describeParts,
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
      if (!(error instanceof SignedOutError)) {
        log.problem('The upload has failed', error)
        stoppedBy = 'crashed'
        report = null
      }
    }
    // Without a report it ended before the first request or in the middle of something.
    report ??= reportOf(job, stoppedBy)
    const newcomers = await findNewcomers(prepared.root, prepared.inRoot, job.plan, job.outcomes)
    report = { ...report, changed: [...report.changed, ...newcomers.map((name) => [name])] }
    if (signal.aborted || this.current.step !== 'moving') return
    const progress = { ...this.current.progress, current: null, wait: null }
    pace.finish(progress, report)
    const { warnings, rules, changed, missing } = prepared
    const news = { sent: job.sent, changed, missing }
    const plan = summarizePlan(job.plan, warnings, rules, news)
    this.set({ step: 'finished', plan, progress, report })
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

const NOTHING_RECALLED: Recall = { recalled: new Map(), lost: new Map() }

/** Everything of the plan that is in the group right now. */
function findSent(known: KnownUpload, plan: UploadPlan, { recalled, lost }: Recall) {
  const { sent } = comparePlan(known, plan.sources)
  return new Set([...sent].filter((file) => !lost.has(file)).concat([...recalled.keys()]))
}

/** The source leaves the root, and what was unpacked from it is not needed any more. */
async function finishSource(
  { temp, done, plan }: Prepared,
  source: PlannedSource,
  sent: ReadonlySet<TopicFile>,
  log: Log,
) {
  const skipped = plan.skipped.map(({ file }) => file)
  const outcome = await done.take(source, sent, skipped)
  if (outcome.moved && source.kind === 'archive') {
    await temp.remove(source.diskPath).catch((error: unknown) => {
      // The next launch will try again.
      log.problem('Unpacked files were not removed', error)
    })
  }
  return outcome
}
