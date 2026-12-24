import { useId, useState } from 'react'
import type { TopicSummary } from '../../core/types'
import { texts } from '../../shared/texts'

export function TopicList({ topics }: { topics: TopicSummary[] }) {
  return (
    <section className="topics" aria-label={texts.plan.listLabel}>
      <div className="row head" aria-hidden="true">
        <span>{texts.plan.columns.topic}</span>
        <span className="number">{texts.plan.columns.files}</span>
        <span className="number">{texts.plan.columns.size}</span>
      </div>
      <ul>
        {topics.map((topic) => (
          <TopicRow key={topic.title} topic={topic} />
        ))}
      </ul>
    </section>
  )
}

function TopicRow({ topic }: { topic: TopicSummary }) {
  const [open, setOpen] = useState(false)
  const foldersId = useId()
  return (
    <li>
      <button
        type="button"
        className="row topic"
        aria-expanded={open}
        aria-controls={foldersId}
        onClick={() => setOpen(!open)}
      >
        <span className="topic-title">{topic.title}</span>
        <Amounts fileCount={topic.fileCount} size={topic.size} />
      </button>
      {open && (
        <ul id={foldersId} className="folders">
          {topic.folders.map(({ path, fileCount, size }) => (
            <li key={path.join('/')} className="row">
              <span>{path.length > 0 ? path.join(' / ') : texts.plan.folderItself}</span>
              <Amounts fileCount={fileCount} size={size} />
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function Amounts({ fileCount, size }: { fileCount: number; size: number }) {
  return (
    <>
      <span className="number">{texts.plan.files(fileCount)}</span>
      <span className="number">{texts.size(size)}</span>
    </>
  )
}
