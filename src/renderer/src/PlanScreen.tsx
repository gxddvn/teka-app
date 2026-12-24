import type { OpenFolder, PlanSummary } from '../../core/types'
import { texts } from '../../shared/texts'
import { IssueList } from './IssueList'
import { TopicList } from './TopicList'
import { usePlan } from './use-plan'

interface PlanScreenProps {
  folder: OpenFolder
  onChooseAnother: () => void
}

export function PlanScreen({ folder, onChooseAnother }: PlanScreenProps) {
  const { scanning, plan, error, refresh } = usePlan(folder)

  return (
    <>
      <header className="toolbar">
        <div className="toolbar-folder">
          <h1>{folder.name}</h1>
          <p className="path">{folder.path}</p>
        </div>
        <button type="button" onClick={refresh} disabled={scanning}>
          {scanning && plan ? texts.plan.refreshing : texts.plan.refresh}
        </button>
        <button type="button" onClick={onChooseAnother}>
          {texts.folder.chooseAnother}
        </button>
      </header>
      {error && !scanning && (
        <p className="banner" role="alert">
          {error}
        </p>
      )}
      <main className="plan" aria-busy={scanning}>
        {plan ? (
          <PlanDetails plan={plan} />
        ) : (
          scanning && (
            <div className="center" role="status">
              <span className="spinner" aria-hidden="true" />
              {texts.plan.scanning}
            </div>
          )
        )}
      </main>
    </>
  )
}

function PlanDetails({ plan }: { plan: PlanSummary }) {
  const { topics, skipped, warnings, maxFileSize } = plan
  return (
    <>
      {topics.length > 0 && (
        <p className="totals">
          <strong>{texts.plan.topics(topics.length)}</strong>
          <span>{texts.plan.files(plan.fileCount)}</span>
          <span>{texts.size(plan.size)}</span>
          <span>{texts.plan.messages(plan.messageCount)}</span>
        </p>
      )}
      {skipped.length > 0 && (
        <IssueList
          title={texts.plan.skippedTitle(skipped.length)}
          items={skipped.map(({ path, size, reason }) => ({
            path,
            note: texts.plan.skipReason(reason, maxFileSize),
            ...(size > 0 ? { size } : {}),
          }))}
        />
      )}
      {warnings.length > 0 && (
        <IssueList
          title={texts.plan.warningsTitle(warnings.length)}
          items={warnings.map(({ path, reason }) => ({
            path,
            note: texts.plan.warningReasons[reason],
          }))}
        />
      )}
      {topics.length > 0 ? (
        <TopicList topics={topics} />
      ) : (
        <div className="center">
          <h2>{texts.plan.emptyTitle}</h2>
          <p>
            {skipped.length + warnings.length > 0
              ? texts.plan.emptyAllSkipped
              : texts.plan.emptyHint}
          </p>
        </div>
      )}
    </>
  )
}
