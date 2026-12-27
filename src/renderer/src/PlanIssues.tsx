import type { PlanSummary } from '../../core/types'
import { IssueList } from './IssueList'
import { useTexts } from './language'

interface PlanIssuesProps {
  plan: PlanSummary
  isOpen?: boolean
}

/** What cannot go to Telegram at all, and why; what is not as it was the last time. */
export function PlanIssues({ plan, isOpen = false }: PlanIssuesProps) {
  const texts = useTexts()
  const { changed, missing, inCloud, split, skipped, warnings, maxFileSize } = plan
  return (
    <>
      {inCloud.files > 0 && (
        <p className="pane">{texts.plan.inCloud(inCloud.files, inCloud.bytes)}</p>
      )}
      {missing.length > 0 && (
        <IssueList
          title={texts.plan.missingTitle(missing.length)}
          items={missing.map((path) => ({ path, note: texts.plan.missing }))}
          isOpen
        />
      )}
      {changed.length > 0 && (
        <IssueList
          title={texts.plan.changedTitle(changed.length)}
          items={changed.map((path) => ({ path, note: texts.plan.changed }))}
          isOpen={isOpen}
        />
      )}
      {split.length > 0 && (
        <IssueList
          title={texts.plan.splitTitle(split.length)}
          items={split.map(({ path, size, parts }) => ({
            path,
            size,
            note: texts.plan.split(parts, maxFileSize),
          }))}
          isOpen={isOpen}
        />
      )}
      {skipped.length > 0 && (
        <IssueList
          title={texts.plan.skippedTitle(skipped.length)}
          items={skipped.map(({ path, reason }) => ({
            path,
            note: texts.plan.skipReasons[reason],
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
