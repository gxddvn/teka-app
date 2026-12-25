import type { ReactNode } from 'react'
import type { SourceSummary, TopicSummary } from '../../core/types'
import { texts } from '../../shared/texts'

interface SourceListProps {
  sources: SourceSummary[]
  /** A line under the name of the source. */
  note?: (source: SourceSummary, index: number) => string | null
  children: (topic: TopicSummary) => ReactNode
}

/** What is sent, one pane for every archive or folder, with its topics inside. */
export function SourceList({ sources, note, children }: SourceListProps) {
  return sources.map((source, index) => {
    const { kind, name, topics } = source
    const text = note?.(source, index)
    return (
      <section key={`${kind}/${name}`} className="pane">
        <h2>
          {name} <span className="kind">{texts.plan.sourceLabel[kind]}</span>
        </h2>
        {text && <p className="note">{text}</p>}
        {topics.map((topic) => (
          <div key={topic.id}>{children(topic)}</div>
        ))}
      </section>
    )
  })
}
