import { useEffect, useState } from 'react'
import type { UploadProgress, UploadReport, UploadState, UploadWait } from '../../core/types'
import { texts } from '../../shared/texts'
import { IssueList } from './IssueList'

interface UploadScreenProps {
  state: Exclude<UploadState, { step: 'idle' }>
  onClose: () => void
}

/** Takes the whole window while files are being sent, and after that shows how it went. */
export function UploadScreen({ state, onClose }: UploadScreenProps) {
  const { progress } = state
  return (
    <main className="upload">
      {state.step === 'running' ? (
        <Running progress={progress} />
      ) : (
        <Finished progress={progress} report={state.report} onClose={onClose} />
      )}
    </main>
  )
}

function Running({ progress }: { progress: UploadProgress }) {
  const { current, wait } = progress
  return (
    <>
      <h1>{texts.upload.running}</h1>
      <Amounts progress={progress} />
      <div className="now">
        {current ? (
          <>
            <p className="muted">{[current.topic, ...current.folder].join(' / ')}</p>
            <p className="path-name">{current.name}</p>
          </>
        ) : (
          <p className="muted">{texts.upload.preparing}</p>
        )}
      </div>
      {wait && <Wait wait={wait} />}
      <p className="muted small">{texts.upload.keepOpen}</p>
    </>
  )
}

function Amounts({
  progress: { fileCount, size, filesDone, bytesDone },
}: {
  progress: UploadProgress
}) {
  return (
    <>
      <progress value={bytesDone} max={size} aria-label={texts.upload.progressLabel} />
      <p className="totals">
        <strong>{texts.upload.files(filesDone, texts.plan.files(fileCount))}</strong>
        <span>{texts.upload.bytes(bytesDone, size)}</span>
      </p>
    </>
  )
}

function Wait({ wait: { reason, until } }: { wait: UploadWait }) {
  if (until !== null) return <Countdown key={until} reason={reason} until={until} />
  return (
    <p className="wait" role="status">
      {texts.upload.offline}
    </p>
  )
}

/** Counts down to the moment when the upload goes on. */
function Countdown({ reason, until }: { reason: UploadWait['reason']; until: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  return (
    <p className="wait" role="timer">
      {texts.upload.waits[reason](texts.upload.time(seconds))}
    </p>
  )
}

interface FinishedProps {
  progress: UploadProgress
  report: UploadReport | null
  onClose: () => void
}

function Finished({ progress, report, onClose }: FinishedProps) {
  const reason = report
    ? report.stoppedBy && texts.upload.stops[report.stoppedBy]
    : texts.upload.crashed
  return (
    <>
      <h1>{reason ? texts.upload.stopped : texts.upload.done}</h1>
      {reason && (
        <p className="problem" role="alert">
          {reason}
        </p>
      )}
      {report ? (
        <p>{texts.upload.sent(report.sentFiles, progress.fileCount)}</p>
      ) : (
        <Amounts progress={progress} />
      )}
      {report && report.failed.length > 0 && (
        <IssueList
          title={texts.upload.failedTitle(report.failed.length)}
          items={report.failed.map(({ path, reason: why }) => ({
            path,
            note: texts.upload.reasons[why],
          }))}
        />
      )}
      {report && report.withoutPreview.length > 0 && (
        <IssueList
          title={texts.upload.withoutPreviewTitle(report.withoutPreview.length)}
          items={report.withoutPreview.map((path) => ({ path, note: texts.upload.withoutPreview }))}
        />
      )}
      {report && report.withoutCaption.length > 0 && (
        <IssueList
          title={texts.upload.withoutCaptionTitle(report.withoutCaption.length)}
          items={report.withoutCaption.map((path) => ({ path, note: texts.upload.withoutCaption }))}
        />
      )}
      <p className="muted">{texts.upload.stays}</p>
      <div>
        <button type="button" className="primary" onClick={onClose}>
          {texts.upload.toPlan}
        </button>
      </div>
    </>
  )
}
