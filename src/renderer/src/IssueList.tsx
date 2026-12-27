import { useTexts } from './language'

export interface Issue {
  path: string[]
  note: string
  size?: number
}

/** Thousands of rows would slow the window down, and nobody reads that far. */
const MAX_ROWS = 200

interface IssueListProps {
  title: string
  items: Issue[]
  isOpen?: boolean
}

export function IssueList({ title, items, isOpen = false }: IssueListProps) {
  const texts = useTexts()
  return (
    <details className="pane issues" open={isOpen}>
      <summary>{title}</summary>
      <ul>
        {items.slice(0, MAX_ROWS).map(({ path, note, size }, index) => (
          <li key={index}>
            <span className="wrap">
              {path.join(' / ')}
              {size !== undefined && ` · ${texts.size(size)}`}
            </span>
            <span className="quiet">{note}</span>
          </li>
        ))}
        {items.length > MAX_ROWS && (
          <li className="quiet">{texts.plan.more(items.length - MAX_ROWS)}</li>
        )}
      </ul>
    </details>
  )
}
