import type { AccountState } from '../../core/types'
import { texts } from '../../shared/texts'

interface TelegramBarProps {
  state: AccountState
  onConnect: () => void
  onSignOut: () => void
}

/** Shows whose account the files will go from. Without one, offers to connect it. */
export function TelegramBar({ state, onConnect, onSignOut }: TelegramBarProps) {
  return (
    <section className="telegram-bar" aria-label={texts.account.barLabel}>
      {state.step === 'signed-in' ? (
        <>
          <p>{texts.account.signedInAs(state.name)}</p>
          <button type="button" onClick={onSignOut}>
            {texts.account.signOut}
          </button>
        </>
      ) : state.step === 'connecting' ? (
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
