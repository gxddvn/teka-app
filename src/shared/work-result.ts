import type { WorkState } from '../core/types'

export type WorkResult = 'all-done' | 'almost' | 'stopped'

/** The report in one word. «All done» is said only when nothing at all has stayed in the folder. */
export function resultOf({
  plan,
  progress,
  report,
}: Extract<WorkState, { step: 'finished' }>): WorkResult {
  if (report.stoppedBy !== null) return 'stopped'
  const isAllMoved = progress.sources.every((outcome) => outcome?.moved)
  return isAllMoved && !plan.leavesBehind ? 'all-done' : 'almost'
}
