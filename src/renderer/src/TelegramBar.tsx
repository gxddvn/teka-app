import { texts } from '../../shared/texts'

/** Shows where the files will go. Until the account is connected, offers to connect it. */
export function TelegramBar({ onConnect }: { onConnect: () => void }) {
  return (
    <section className="telegram-bar">
      <p>{texts.account.notConnected}</p>
      <button type="button" onClick={onConnect}>
        {texts.account.connect}
      </button>
    </section>
  )
}
