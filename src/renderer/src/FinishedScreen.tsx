import type {
  SourceOutcome,
  SourceSummary,
  StayReason,
  UploadReport,
  WorkState,
} from '../../core/types'
import { resultOf } from '../../shared/work-result'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { Icon } from './Icon'
import { IssueList } from './IssueList'
import { useTexts } from './language'
import { PlanIssues } from './PlanIssues'

interface FinishedScreenProps {
  state: Extract<WorkState, { step: 'finished' }>
  error: string | null
  isSignedIn: boolean
  onSignIn: () => void
  onRetry: () => void
  onShowFolder: () => void
  onClose: () => void
}

/** All of it is in Telegram, and only the move is left. */
const NOT_MOVED: ReadonlySet<StayReason> = new Set(['in-use', 'move-failed'])

/** What has got to Telegram, what has not, and what can be done about it. */
export function FinishedScreen(props: FinishedScreenProps) {
  const texts = useTexts()
  const { state, error, isSignedIn, onSignIn, onRetry, onShowFolder, onClose } = props
  const { plan, progress, report } = state
  const { sources: outcomes } = progress
  const { sentFiles: sent, stoppedBy } = report
  const result = resultOf(state)
  const isStopped = result === 'stopped'
  const isAllDone = result === 'all-done'
  const isAllMoved = outcomes.every((outcome) => outcome?.moved)
  // A file that has disappeared from a folder that has left cannot be sent any more.
  const canRetry =
    isStopped ||
    (report.failed.length > 0 && !isAllMoved) ||
    outcomes.some((outcome) => outcome?.moved === false && NOT_MOVED.has(outcome.reason))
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
      <h1>{texts.finished.titles[result]}</h1>
      <ErrorNote error={error ?? (stoppedBy && texts.finished.stops[stoppedBy])} />
      {report.recalledFiles > 0 && <p>{texts.finished.recalled(report.recalledFiles)}</p>}
      <div className="fill">
        <section className="pane">
          <ul className="outcomes">
            {plan.sources.map((source, index) => (
              <Outcome key={index} source={source} outcome={outcomes[index] ?? null} />
            ))}
          </ul>
        </section>
        <ReportLists report={report} />
        <PlanIssues plan={plan} isOpen={plan.leavesBehind} />
      </div>
      <p className="quiet">
        {isAllMoved ? texts.finished.tidy : texts.finished.remembers}{' '}
        <button type="button" className="link" onClick={onShowFolder}>
          {texts.finished.showFolder}
        </button>
      </p>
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

interface OutcomeProps {
  source: SourceSummary
  outcome: SourceOutcome | null
}

function Outcome({ source: { name }, outcome }: OutcomeProps) {
  const { outcomes, stays } = useTexts().finished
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
  const texts = useTexts()
  const { failed, waiting, changed, withoutPreview, withoutCaption } = report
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
      {changed.length > 0 && (
        <IssueList
          title={texts.finished.changedTitle(changed.length)}
          items={changed.map((path) => ({ path, note: texts.finished.changed }))}
          isOpen
        />
      )}
      {waiting.length > 0 && (
        <IssueList
          title={texts.finished.waitingTitle(waiting.length)}
          items={waiting.map((path) => ({ path, note: texts.finished.waiting }))}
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
