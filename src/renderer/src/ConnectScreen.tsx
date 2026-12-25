import { useId, useState } from 'react'
import type { AccountState, QrCode } from '../../core/types'
import { texts } from '../../shared/texts'
import { KeyForm } from './KeyForm'
import type { Account } from './use-account'

interface ConnectScreenProps {
  state: Exclude<AccountState, { step: 'signed-in' }>
  account: Account
  onLater: () => void
}

/** Everything between the first launch and a working account, one step at a time. */
export function ConnectScreen({ state, account, onLater }: ConnectScreenProps) {
  switch (state.step) {
    case 'key':
      return <KeyForm problem={state.problem} onSave={account.saveKey} onLater={onLater} />
    case 'signed-out':
      return (
        <main className="center">
          <h1>{texts.account.signIn.title}</h1>
          {state.problem ? (
            <p className="problem" role="alert">
              {texts.account.signIn.problems[state.problem]}
            </p>
          ) : (
            <p>{texts.account.signIn.hint}</p>
          )}
          <div className="actions">
            <button type="button" className="primary" onClick={account.signIn}>
              {texts.account.signIn.start}
            </button>
            <button type="button" onClick={account.changeKey}>
              {texts.account.key.change}
            </button>
            <button type="button" onClick={onLater}>
              {texts.account.later}
            </button>
          </div>
        </main>
      )
    case 'connecting':
      return (
        <main className="center">
          <span className="spinner" aria-hidden="true" />
          <p role="status">{texts.account.connecting}</p>
          <button type="button" onClick={account.cancelSignIn}>
            {texts.account.cancel}
          </button>
        </main>
      )
    case 'qr':
      return (
        <main className="center">
          <h1>{texts.account.signIn.scanTitle}</h1>
          <QrImage code={state.code} />
          <ol>
            {texts.account.signIn.scanSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <button type="button" onClick={account.cancelSignIn}>
            {texts.account.cancel}
          </button>
        </main>
      )
    case 'password':
      return <PasswordForm state={state} account={account} />
  }
}

/** Always dark on white: phones do not read inverted codes well. */
function QrImage({ code: { size, path } }: { code: QrCode }) {
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={texts.account.signIn.qrLabel}
      shapeRendering="crispEdges"
    >
      <path d={path} />
    </svg>
  )
}

interface PasswordFormProps {
  state: Extract<AccountState, { step: 'password' }>
  account: Account
}

function PasswordForm({ state: { hint, wrong, checking }, account }: PasswordFormProps) {
  const [password, setPassword] = useState('')
  const problemId = useId()
  return (
    <main className="setup">
      <h1>{texts.account.password.title}</h1>
      <p className="muted">{texts.account.password.why}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          account.sendPassword(password)
          setPassword('')
        }}
      >
        <label>
          {texts.account.password.label}
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="off"
            autoFocus
            disabled={checking}
            {...(wrong ? { 'aria-invalid': true, 'aria-describedby': problemId } : {})}
          />
        </label>
        {hint && <p className="muted small">{texts.account.password.hint(hint)}</p>}
        {wrong && (
          <p id={problemId} className="problem" role="alert">
            {texts.account.password.wrong}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={checking || !password}>
            {checking ? texts.account.password.checking : texts.account.password.send}
          </button>
          <button type="button" onClick={account.cancelSignIn}>
            {texts.account.cancel}
          </button>
        </div>
      </form>
    </main>
  )
}
