import { useEffect, useId, useState } from 'react'
import type { TelegramChat } from '../../core/telegram'
import type { TopicTarget } from '../../core/topic-match'
import type { PlanSummary, TopicContents, TopicSummary } from '../../core/types'
import type { Texts } from '../../shared/texts'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { Icon } from './Icon'
import { IssueList, type Issue } from './IssueList'
import { useTexts } from './language'
import { PlanIssues } from './PlanIssues'
import { SourceList } from './SourceList'
import { useTopics } from './use-topics'

interface PlanScreenProps {
  plan: PlanSummary
  /** The group when files can go to it right now. */
  chat: TelegramChat | null
  error: string | null
  onStart: (chatId: number, isAgain: boolean) => void
  onBack: () => void
}

/** What goes where. Nothing has been sent yet, and the owner decides. */
export function PlanScreen({ plan, chat, error, onStart, onBack }: PlanScreenProps) {
  const texts = useTexts()
  const { targetOf, loading, error: topicsError, refresh } = useTopics(chat?.id ?? null, plan)
  const [isAgain, setAgain] = useState(false)
  const topics = plan.sources.flatMap((source) => source.topics)
  if (topics.length === 0) return <EmptyPlan plan={plan} onBack={onBack} />

  const topicIssues = targetOf ? findTopicIssues(topics, targetOf, texts) : []
  const known = isAgain ? 0 : plan.sentFiles
  const newFiles = plan.fileCount - known
  const newSize = plan.size - (isAgain ? 0 : plan.sentSize)
  return (
    <Glass
      inside={
        <>
          <strong className="number">{texts.number(newFiles)}</strong>
          <p>
            {known > 0
              ? texts.plan.willGo(newFiles, newSize)
              : texts.plan.inTopics(newFiles, topics.length, newSize)}
          </p>
          {known > 0 && <p>{texts.plan.alreadySent(known)}</p>}
        </>
      }
    >
      <h1>{texts.plan.title}</h1>
      <ErrorNote error={error} />
      <ErrorNote error={topicsError && texts.plan.topicsFailed(topicsError)} />
      {newFiles === 0 && <p>{texts.plan.nothingNew}</p>}
      <div className="fill">
        {topicIssues.length > 0 && (
          <IssueList title={texts.plan.topicIssuesTitle(topicIssues.length)} items={topicIssues} />
        )}
        <PlanIssues plan={plan} />
        <SourceList
          sources={plan.sources}
          note={({ hasGaps }) => (hasGaps ? texts.plan.staysHere : null)}
        >
          {(topic) => <TopicRow topic={topic} state={targetOf?.(topic.title).state} />}
        </SourceList>
      </div>
      {plan.sentFiles > 0 && (
        <label className="choice">
          <input
            type="checkbox"
            checked={isAgain}
            onChange={(event) => setAgain(event.target.checked)}
          />
          {texts.plan.sendAgain}
        </label>
      )}
      <div className="actions">
        <button
          type="button"
          className="go"
          disabled={!chat}
          onClick={() => chat && onStart(chat.id, isAgain)}
        >
          {texts.plan.start}
        </button>
        <button type="button" onClick={onBack}>
          {texts.plan.back}
        </button>
        {(topicsError ?? topicIssues.length > 0) && (
          <button type="button" onClick={refresh} disabled={loading}>
            {texts.plan.checkAgain}
          </button>
        )}
        {loading && !targetOf && (
          <span role="status" className="quiet">
            {texts.plan.checkingTopics}
          </span>
        )}
      </div>
    </Glass>
  )
}

function EmptyPlan({ plan, onBack }: { plan: PlanSummary; onBack: () => void }) {
  const texts = useTexts()
  const hasReasons = plan.missing.length + plan.skipped.length + plan.warnings.length > 0
  return (
    <Glass calm inside={<Icon name="folder" />}>
      <h1>{texts.plan.emptyTitle}</h1>
      <p>{hasReasons ? texts.plan.emptyWithReasons : texts.plan.emptyHint}</p>
      <div className="fill">
        <PlanIssues plan={plan} />
      </div>
      <div className="actions">
        <button type="button" className="go" onClick={onBack}>
          {texts.plan.back}
        </button>
      </div>
    </Glass>
  )
}

function TopicRow({ topic, state }: { topic: TopicSummary; state?: TopicTarget['state'] }) {
  const texts = useTexts()
  const [open, setOpen] = useState(false)
  const filesId = useId()
  return (
    <>
      <button
        type="button"
        className="topic"
        aria-expanded={open}
        aria-controls={filesId}
        onClick={() => setOpen(!open)}
      >
        <b>{topic.title}</b>
        <span className="number">
          {texts.plan.files(topic.fileCount)}, {texts.size(topic.size)}
          {topic.sentFiles > 0 && `, ${texts.plan.topicSent(topic.sentFiles, topic.fileCount)}`}
        </span>
        {state && <span className={`tag ${state}`}>{texts.plan.targets[state]}</span>}
      </button>
      {open && <TopicFiles id={filesId} topicId={topic.id} />}
    </>
  )
}

/** Files in the order in which they will be sent, with a caption over every folder. */
function TopicFiles({ id, topicId }: { id: string; topicId: number }) {
  const texts = useTexts()
  const [contents, setContents] = useState<TopicContents | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    window.teka.topicFiles(topicId).then(
      (answer) => {
        if (active) setContents(answer)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [topicId])

  if (failed) return <ErrorNote error={texts.unexpectedError} />
  const files = contents?.files ?? []
  return (
    <ul id={id} className="files">
      {files.map(({ folder, name, size, isSent }, index) => {
        const path = folder.join(' / ')
        const isNewFolder = path !== '' && path !== files[index - 1]?.folder.join(' / ')
        return (
          <li key={index}>
            {isNewFolder && <p className="caption">{path}</p>}
            <span className="wrap">{name}</span>
            <span className="number">
              {texts.size(size)}
              {isSent && `, ${texts.plan.fileSent}`}
            </span>
          </li>
        )
      })}
      {contents && contents.total > files.length && (
        <li>{texts.plan.moreFiles(contents.total - files.length)}</li>
      )}
    </ul>
  )
}

function findTopicIssues(
  topics: TopicSummary[],
  targetOf: (title: string) => TopicTarget,
  texts: Texts,
): Issue[] {
  return topics.flatMap(({ title }): Issue[] => {
    const { state, hasTwins } = targetOf(title)
    if (state === 'closed') return [{ path: [title], note: texts.plan.closedTopic }]
    return hasTwins ? [{ path: [title], note: texts.plan.twinTopics }] : []
  })
}
