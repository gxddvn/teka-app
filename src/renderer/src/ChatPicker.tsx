import { useEffect, useState } from 'react'
import type { TelegramChat } from '../../core/telegram'
import type { ChatListResult } from '../../core/types'
import { texts } from '../../shared/texts'

interface ChatPickerProps {
  onPick: (chatId: number) => void
  onBack: () => void
}

type Listing = ChatListResult | 'loading' | 'crashed'

/** Groups and channels of the account with a search by name. */
export function ChatPicker({ onPick, onBack }: ChatPickerProps) {
  const [attempt, setAttempt] = useState(0)
  const [listing, setListing] = useState<Listing>('loading')
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    const finish = (next: Listing) => {
      if (active) setListing(next)
    }
    window.teka.listChats().then(finish, () => finish('crashed'))
    return () => {
      active = false
    }
  }, [attempt])

  return (
    <main className="picker">
      <header>
        <h1>{texts.chat.pickTitle}</h1>
        <button type="button" onClick={onBack}>
          {texts.chat.back}
        </button>
      </header>
      <p className="muted">{texts.chat.pickHint}</p>
      {listing === 'loading' ? (
        <div className="center" role="status">
          <span className="spinner" aria-hidden="true" />
          {texts.chat.listLoading}
        </div>
      ) : listing === 'crashed' || !listing.ok ? (
        <div className="center">
          <p className="problem" role="alert">
            {listing === 'crashed' ? texts.unexpectedError : texts.chat.problems[listing.problem]}
          </p>
          <button
            type="button"
            onClick={() => {
              setListing('loading')
              setAttempt(attempt + 1)
            }}
          >
            {texts.chat.retry}
          </button>
        </div>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={texts.chat.search}
            aria-label={texts.chat.search}
            autoFocus
          />
          <ChatList chats={listing.chats} query={query} onPick={onPick} />
        </>
      )}
    </main>
  )
}

interface ChatListProps {
  chats: TelegramChat[]
  query: string
  onPick: (chatId: number) => void
}

function ChatList({ chats, query, onPick }: ChatListProps) {
  const wanted = toSearchKey(query)
  const found = chats.filter(({ title }) => toSearchKey(title).includes(wanted))
  if (found.length === 0) {
    return (
      <p className="center muted">
        {chats.length === 0 ? texts.chat.empty : texts.chat.nothingFound}
      </p>
    )
  }
  return (
    <ul className="chats" aria-label={texts.chat.listLabel}>
      {found.map(({ id, title, kind, hasTopics }) => (
        <li key={id}>
          <button type="button" onClick={() => onPick(id)}>
            <span>{title}</span>
            <span className="muted">{texts.chat.kinds[hasTopics ? 'withTopics' : kind]}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function toSearchKey(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase('uk').trim()
}
