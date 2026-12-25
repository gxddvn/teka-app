import type { PlanSummary } from '../../core/types'
import { texts } from '../../shared/texts'
import { IssueList } from './IssueList'

interface PlanIssuesProps {
  plan: PlanSummary
  isOpen?: boolean
}

/** What cannot go to Telegram at all, and why. */
export function PlanIssues({ plan, isOpen = false }: PlanIssuesProps) {
  const { skipped, warnings, maxFileSize } = plan
  return (
    <>
      {skipped.length > 0 && (
        <IssueList
          title={texts.plan.skippedTitle(skipped.length)}
          items={skipped.map(({ path, size, reason }) => ({
            path,
            note: texts.plan.skipReason(reason, maxFileSize),
            ...(reason === 'empty' ? {} : { size }),
          }))}
          isOpen={isOpen}
        />
      )}
      {warnings.length > 0 && (
        <IssueList
          title={texts.plan.warningsTitle(warnings.length)}
          items={warnings.map(({ path, reason }) => ({
            path,
            note: texts.plan.warningReasons[reason],
          }))}
          isOpen={isOpen}
        />
      )}
    </>
  )
}
