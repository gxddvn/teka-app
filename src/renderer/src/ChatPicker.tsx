import { useEffect, useState } from 'react'
import type { TelegramChat } from '../../core/telegram'
import type { ChatListResult } from '../../core/types'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { Icon } from './Icon'
import { useTexts } from './language'

interface ChatPickerProps {
  onPick: (chatId: number) => void
  onBack: () => void
}

type Listing = ChatListResult | 'loading' | 'crashed'

/** Groups that the owner has created, with a search by name. */
export function ChatPicker({ onPick, onBack }: ChatPickerProps) {
  const texts = useTexts()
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

  const hasFailed = listing === 'crashed' || (listing !== 'loading' && !listing.ok)
  return (
    <Glass inside={<Icon name="plane" />}>
      <h1>{texts.chat.pickTitle}</h1>
      <p>{texts.chat.pickHint}</p>
      {listing === 'loading' ? (
        <p role="status" className="fill quiet">
          {texts.chat.listLoading}
        </p>
      ) : listing === 'crashed' || !listing.ok ? (
        <div className="fill">
          <ErrorNote
            error={
              listing === 'crashed' ? texts.unexpectedError : texts.chat.problems[listing.problem]
            }
          />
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
      <div className="actions">
        {hasFailed && (
          <button
            type="button"
            className="go"
            onClick={() => {
              setListing('loading')
              setAttempt(attempt + 1)
            }}
          >
            {texts.chat.retry}
          </button>
        )}
        <button type="button" onClick={onBack}>
          {texts.chat.back}
        </button>
      </div>
    </Glass>
  )
}

interface ChatListProps {
  chats: TelegramChat[]
  query: string
  onPick: (chatId: number) => void
}

function ChatList({ chats, query, onPick }: ChatListProps) {
  const texts = useTexts()
  const wanted = toSearchKey(query)
  const found = chats.filter(({ title }) => toSearchKey(title).includes(wanted))
  if (found.length === 0) {
    return (
      <p className="fill quiet">
        {chats.length === 0 ? texts.chat.empty : texts.chat.nothingFound}
      </p>
    )
  }
  return (
    <ul className="fill chats" aria-label={texts.chat.listLabel}>
      {found.map(({ id, title, kind, hasTopics }) => (
        <li key={id}>
          <button type="button" onClick={() => onPick(id)}>
            <b>{title}</b>
            <span>{texts.chat.kinds[hasTopics ? 'withTopics' : kind]}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function toSearchKey(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase('uk').trim()
}
