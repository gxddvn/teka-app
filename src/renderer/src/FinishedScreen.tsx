import type { SourceOutcome, SourceSummary, UploadReport, WorkState } from '../../core/types'
import { texts } from '../../shared/texts'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { Icon } from './Icon'
import { IssueList } from './IssueList'
import { PlanIssues } from './PlanIssues'

interface FinishedScreenProps {
  state: Extract<WorkState, { step: 'finished' }>
  error: string | null
  isSignedIn: boolean
  onSignIn: () => void
  onRetry: () => void
  onClose: () => void
}

/** What has got to Telegram, what has not, and what can be done about it. */
export function FinishedScreen(props: FinishedScreenProps) {
  const { state, error, isSignedIn, onSignIn, onRetry, onClose } = props
  const { plan, progress, report } = state
  const { sources: outcomes } = progress
  const sent = report?.sentFiles ?? progress.done.files
  const isStopped = report === null || report.stoppedBy !== null
  const isAllMoved = outcomes.every((outcome) => outcome?.moved)
  const isAllDone = !isStopped && isAllMoved && !plan.leavesBehind
  const canRetry =
    isStopped ||
    report.failed.length > 0 ||
    outcomes.some((outcome) => outcome?.moved === false && outcome.reason === 'move-failed')
  const share = progress.size > 0 ? progress.done.bytes / progress.size : 0

  return (
    <Glass
      calm={isAllDone}
      level={isAllDone ? 1 : Math.min(share, 0.94)}
      inside={
        isAllDone ? (
          <>
            <Icon name="check" />
            <p>{texts.finished.sent(sent, plan.fileCount)}</p>
          </>
        ) : (
          <>
            <strong className="number">{texts.moving.percent(sent / plan.fileCount)}</strong>
            <p>{texts.finished.sent(sent, plan.fileCount)}</p>
          </>
        )
      }
    >
      <h1>
        {isStopped
          ? texts.finished.stopped
          : isAllDone
            ? texts.finished.allDone
            : texts.finished.almost}
      </h1>
      <ErrorNote error={error ?? findStop(report)} />
      <div className="fill">
        <section className="pane">
          <ul className="outcomes">
            {plan.sources.map((source, index) => (
              <Outcome key={index} source={source} outcome={outcomes[index] ?? null} />
            ))}
          </ul>
        </section>
        {report && <ReportLists report={report} />}
        <PlanIssues plan={plan} isOpen={plan.leavesBehind} />
      </div>
      <p className="quiet">{isAllMoved ? texts.finished.tidy : texts.finished.remembers}</p>
      <div className="actions">
        {canRetry &&
          (isSignedIn ? (
            <button type="button" className="go" onClick={onRetry}>
              {isStopped ? texts.finished.goOn : texts.finished.again}
            </button>
          ) : (
            <button type="button" className="go" onClick={onSignIn}>
              {texts.finished.signIn}
            </button>
          ))}
        <button type="button" className={canRetry ? undefined : 'go'} onClick={onClose}>
          {isAllDone ? texts.finished.more : texts.finished.toStart}
        </button>
      </div>
    </Glass>
  )
}

function findStop(report: UploadReport | null): string | null {
  if (!report) return texts.finished.crashed
  return report.stoppedBy && texts.finished.stops[report.stoppedBy]
}

interface OutcomeProps {
  source: SourceSummary
  outcome: SourceOutcome | null
}

function Outcome({ source: { name }, outcome }: OutcomeProps) {
  const { outcomes, stays } = texts.finished
  return (
    <li className={outcome?.moved ? 'moved' : 'stays'}>
      <b>{name}</b>
      <span>
        {!outcome ? outcomes.waiting : outcome.moved ? outcomes.moved : stays[outcome.reason]}
      </span>
    </li>
  )
}

function ReportLists({ report }: { report: UploadReport }) {
  const { failed, withoutPreview, withoutCaption } = report
  return (
    <>
      {failed.length > 0 && (
        <IssueList
          title={texts.finished.failedTitle(failed.length)}
          items={failed.map(({ path, reason }) => ({
            path,
            note: texts.finished.reasons[reason],
          }))}
          isOpen
        />
      )}
      {withoutPreview.length > 0 && (
        <IssueList
          title={texts.finished.withoutPreviewTitle(withoutPreview.length)}
          items={withoutPreview.map((path) => ({ path, note: texts.finished.withoutPreview }))}
        />
      )}
      {withoutCaption.length > 0 && (
        <IssueList
          title={texts.finished.withoutCaptionTitle(withoutCaption.length)}
          items={withoutCaption.map((path) => ({ path, note: texts.finished.withoutCaption }))}
        />
      )}
    </>
  )
}
