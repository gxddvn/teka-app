import type { TelegramChat } from '../../core/telegram'
import type { OpenFolder, PlanSummary } from '../../core/types'
import { texts } from '../../shared/texts'
import { IssueList, type Issue } from './IssueList'
import { TopicList } from './TopicList'
import { usePlan } from './use-plan'
import { useTopics, type PlanTargets } from './use-topics'

interface PlanScreenProps {
  folder: OpenFolder
  /** The chat the files can go to; null when there is none yet. */
  chat: TelegramChat | null
  onChooseAnother: () => void
  onStart: (chatId: number) => void
}

export function PlanScreen({ folder, chat, onChooseAnother, onStart }: PlanScreenProps) {
  const { scanning, plan, error, refresh } = usePlan(folder)
  const targets = useTopics(chat?.id ?? null, plan)
  const canStart = chat !== null && !scanning && plan !== null && plan.topics.length > 0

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
        <button
          type="button"
          className="primary"
          disabled={!canStart}
          onClick={() => chat && onStart(chat.id)}
        >
          {texts.upload.start}
        </button>
      </header>
      {error && !scanning && (
        <p className="banner" role="alert">
          {error}
        </p>
      )}
      <main className="plan" aria-busy={scanning}>
        {plan ? (
          <PlanDetails plan={plan} targets={targets} />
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

interface PlanDetailsProps {
  plan: PlanSummary
  targets: PlanTargets
}

function PlanDetails({ plan, targets: { targetOf, error } }: PlanDetailsProps) {
  const { topics, skipped, warnings, maxFileSize } = plan
  const topicIssues = targetOf
    ? topics.flatMap<Issue>(({ title }) => {
        const { state, hasTwins } = targetOf(title)
        if (state === 'closed') return [{ path: [title], note: texts.plan.closedTopic }]
        return hasTwins ? [{ path: [title], note: texts.plan.twinTopics }] : []
      })
    : []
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
      {error && (
        <p className="problem" role="alert">
          {texts.plan.topicsFailed(error)}
        </p>
      )}
      {topicIssues.length > 0 && (
        <IssueList title={texts.plan.topicIssuesTitle(topicIssues.length)} items={topicIssues} />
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
        <TopicList topics={topics} targetOf={targetOf} />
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
