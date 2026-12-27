import { useEffect, useRef, useState } from 'react'
import type { SourceOutcome, TopicSummary, UploadWait, WorkState } from '../../core/types'
import type { Texts } from '../../shared/texts'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { useTexts } from './language'
import { SourceList } from './SourceList'

interface MovingScreenProps {
  state: Extract<WorkState, { step: 'moving' }>
  error: string | null
  onPause: () => void
  onResume: () => void
  onCancel: () => void
}

/** Files are on their way: the vessel fills up, and so does the tube of every topic. */
export function MovingScreen(props: MovingScreenProps) {
  const texts = useTexts()
  const { state, error, onPause, onResume, onCancel } = props
  const { sources, progress, isPaused } = state
  const { fileCount, size, done, current, wait, pace } = progress
  const share = size > 0 ? done.bytes / size : 0
  const titles = sources.flatMap(({ topics }) => topics.map(({ title }) => title))
  const path = current && [titles[current.topicId], ...current.folder, current.name].join(' / ')

  return (
    <Glass
      level={share}
      inside={
        <>
          <strong className="number">{texts.moving.percent(share)}</strong>
          <p className="number">{texts.moving.files(done.files, fileCount)}</p>
          <p className="number">{texts.moving.bytes(done.bytes, size)}</p>
          <progress className="hidden" value={share} aria-label={texts.moving.progressLabel} />
        </>
      }
    >
      <h1>{isPaused ? texts.moving.paused : texts.moving.title}</h1>
      <ErrorNote error={error} />
      <div className="fill">
        <SourceList
          sources={sources}
          note={(_source, index) => describeOutcome(progress.sources[index] ?? null, texts)}
        >
          {(topic) => (
            <Tube
              topic={topic}
              done={progress.topics[topic.id] ?? { files: 0, bytes: 0 }}
              isCurrent={topic.id === current?.topicId}
            />
          )}
        </SourceList>
      </div>
      <div className="now">
        {wait && wait.reason !== 'icloud' && !isPaused ? (
          <Wait wait={wait} />
        ) : (
          <p className="wrap">
            {isPaused
              ? texts.moving.pausing
              : path
                ? wait
                  ? texts.moving.fromCloud(path)
                  : path
                : texts.moving.checking}
          </p>
        )}
        {/* The line is there from the start, so the buttons do not move when the speed is known. */}
        <p className="quiet number">{pace ? texts.moving.pace(pace) : '\u00a0'}</p>
        <p className="quiet">{texts.moving.order}</p>
      </div>
      <div className="actions">
        <button
          type="button"
          className={isPaused ? 'go' : undefined}
          onClick={isPaused ? onResume : onPause}
        >
          {isPaused ? texts.moving.resume : texts.moving.pause}
        </button>
        <button type="button" onClick={onCancel}>
          {texts.moving.cancel}
        </button>
      </div>
    </Glass>
  )
}

function describeOutcome(outcome: SourceOutcome | null, texts: Texts): string | null {
  if (!outcome) return null
  return outcome.moved ? texts.finished.outcomes.moved : texts.finished.stays[outcome.reason]
}

interface TubeProps {
  topic: TopicSummary
  done: { files: number; bytes: number }
  isCurrent: boolean
}

function Tube({ topic: { title, fileCount, size }, done, isCurrent }: TubeProps) {
  const texts = useTexts()
  const tube = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The work goes from the bottom up, so the busy topic may be out of sight.
    if (isCurrent) tube.current?.scrollIntoView({ block: 'nearest' })
  }, [isCurrent])

  return (
    <div ref={tube} className="tube" {...(isCurrent ? { 'aria-current': true } : {})}>
      <b>{title}</b>
      <span className="number">
        {done.files === fileCount
          ? texts.moving.topicDone(fileCount)
          : texts.moving.topicFiles(done.files, fileCount)}
      </span>
      <i>
        <i style={{ transform: `scaleX(${size > 0 ? done.bytes / size : 0})` }} />
      </i>
    </div>
  )
}

type TelegramWait = Exclude<UploadWait, { reason: 'icloud' }>

function Wait({ wait: { reason, until } }: { wait: TelegramWait }) {
  const texts = useTexts()
  if (until !== null) return <Countdown key={until} reason={reason} until={until} />
  return <p role="status">{texts.moving.offline}</p>
}

/** Counts down to the moment when the upload goes on. */
function Countdown({ reason, until }: { reason: TelegramWait['reason']; until: number }) {
  const texts = useTexts()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  return (
    <p role="timer" className="number">
      {texts.moving.waits[reason](texts.moving.time(seconds))}
    </p>
  )
}
