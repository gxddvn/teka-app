import { texts } from '../../shared/texts'

export interface Issue {
  path: string[]
  note: string
  size?: number
}

/** Thousands of rows would slow the window down, and nobody reads that far. */
const MAX_ROWS = 200

export function IssueList({ title, items }: { title: string; items: Issue[] }) {
  return (
    <details className="issues">
      <summary>{title}</summary>
      <ul>
        {items.slice(0, MAX_ROWS).map(({ path, note, size }, index) => (
          <li key={index}>
            <span className="issue-path">
              {path.join(' / ')}
              {size !== undefined && <span className="muted"> · {texts.size(size)}</span>}
            </span>
            <span className="muted">{note}</span>
          </li>
        ))}
        {items.length > MAX_ROWS && (
          <li className="muted">{texts.plan.more(items.length - MAX_ROWS)}</li>
        )}
      </ul>
    </details>
  )
}
