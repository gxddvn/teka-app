import type { WorkState } from '../core/types'

export type WorkResult = 'all-done' | 'almost' | 'stopped'

/**
 * The report in one word. «All done» is said only when every file has got to Telegram and nothing at
 * all has stayed in the folder.
 */
export function resultOf({
  plan,
  progress,
  report,
}: Extract<WorkState, { step: 'finished' }>): WorkResult {
  if (report.stoppedBy !== null) return 'stopped'
  const isAllMoved = progress.sources.every((outcome) => outcome?.moved)
  const hasIssues = report.failed.length + report.waiting.length + report.changed.length > 0
  return isAllMoved && !plan.leavesBehind && !hasIssues ? 'all-done' : 'almost'
}
