import type { AccountState } from '../../core/types'
import { texts } from '../../shared/texts'
import type { ChosenChat } from './use-chat'

interface AccountBarProps {
  state: Exclude<AccountState, { step: 'signed-in' }>
  onConnect: () => void
}

/** While there is no account: offers to connect it. */
export function AccountBar({ state, onConnect }: AccountBarProps) {
  return (
    <section className="telegram-bar" aria-label={texts.account.barLabel}>
      {state.step === 'connecting' ? (
        <p role="status">{texts.account.connecting}</p>
      ) : (
        <>
          <p>{texts.account.notConnected}</p>
          <button type="button" onClick={onConnect}>
            {texts.account.connect}
          </button>
        </>
      )}
    </section>
  )
}

interface ChatBarProps {
  accountName: string
  chosen: ChosenChat
  onPick: () => void
  onSignOut: () => void
}

/** Where the files will go: the group and the account they are sent from. */
export function ChatBar({ accountName, chosen, onPick, onSignOut }: ChatBarProps) {
  const { loading, chat, error, obstacle } = chosen
  return (
    <section className="telegram-bar" aria-label={texts.account.barLabel}>
      <div>
        {loading ? (
          <p role="status">{texts.chat.loading}</p>
        ) : error ? (
          <p className="problem" role="alert">
            {error}
          </p>
        ) : (
          <p className={chat ? 'chat-title' : undefined}>{chat ? chat.title : texts.chat.none}</p>
        )}
        {obstacle && !loading && (
          <p className="problem" role="alert">
            {texts.chat.obstacles[obstacle]}
          </p>
        )}
        <p className="muted small">{texts.account.signedInAs(accountName)}</p>
      </div>
      {(error ?? obstacle) && !loading && (
        <button type="button" onClick={chosen.refresh}>
          {error ? texts.chat.retry : texts.chat.checkAgain}
        </button>
      )}
      <button type="button" onClick={onPick} disabled={loading}>
        {chat ? texts.chat.change : texts.chat.choose}
      </button>
      <button type="button" onClick={onSignOut}>
        {texts.account.signOut}
      </button>
    </section>
  )
}
