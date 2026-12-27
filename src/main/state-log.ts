import type { AccountState, UploadReport, WorkState } from '../core/types'
import type { Log } from './log-file'

/** Tells the log about every new step: numbers and reasons only, never names. */
export class StateLog {
  private lastAccount = ''
  private lastWork = ''

  constructor(private readonly log: Pick<Log, 'note'>) {}

  account(state: AccountState): void {
    const line = `Account: ${describeAccount(state)}`
    if (line !== this.lastAccount) this.log.note(line)
    this.lastAccount = line
  }

  work(state: WorkState): void {
    const line = `Work: ${describeWork(state)}`
    if (line !== this.lastWork) this.log.note(line)
    this.lastWork = line
  }
}

function describeAccount(state: AccountState): string {
  if (state.step === 'key' || state.step === 'signed-out')
    return withReason(state.step, state.problem)
  if (state.step === 'password') return withReason('password', state.wrong ? 'wrong' : null)
  return state.step
}

function describeWork(state: WorkState): string {
  switch (state.step) {
    case 'idle':
      return withReason('idle', state.problem)
    case 'no-space':
      return `no space, needs ${String(state.need)} bytes, has ${String(state.free)}`
    case 'plan': {
      const { fileCount, size, sentFiles, sources, skipped, warnings } = state.plan
      const total = `${String(fileCount)} files, ${String(size)} bytes, ${String(sources.length)} sources`
      const reasons = countReasons([...skipped, ...warnings])
      return `plan of ${total}, sent before: ${String(sentFiles)}, left out: ${reasons}`
    }
    case 'moving':
      return state.isPaused ? 'paused' : 'moving'
    case 'finished': {
      const moved = state.progress.sources.filter((outcome) => outcome?.moved).length
      const stayed = state.progress.sources.flatMap((outcome) =>
        outcome && !outcome.moved ? [outcome] : [],
      )
      return [
        withReason('finished', state.report.stoppedBy),
        describeReport(state.report),
        `sources moved: ${String(moved)}, stayed: ${countReasons(stayed)}`,
      ].join(', ')
    }
    default:
      return state.step
  }
}

function describeReport(report: UploadReport): string {
  const { sentFiles, failed, waiting, changed, withoutPreview, withoutCaption } = report
  return [
    `sent: ${String(sentFiles)}`,
    `failed: ${countReasons(failed)}`,
    `waiting: ${String(waiting.length)}`,
    `changed: ${String(changed.length)}`,
    `without preview: ${String(withoutPreview.length)}`,
    `without caption: ${String(withoutCaption.length)}`,
  ].join(', ')
}

function withReason(what: string, reason: string | null): string {
  return reason === null ? what : `${what} (${reason})`
}

/** «2 empty + 1 refused», or 0. */
function countReasons(items: readonly { reason: string }[]): string {
  const counts = new Map<string, number>()
  for (const { reason } of items) counts.set(reason, (counts.get(reason) ?? 0) + 1)
  return [...counts].map(([reason, count]) => `${String(count)} ${reason}`).join(' + ') || '0'
}
