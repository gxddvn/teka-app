import { useId, useState, type ReactNode } from 'react'
import type { AccountState, QrCode } from '../../core/types'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { Icon } from './Icon'
import { KeyForm } from './KeyForm'
import { useTexts } from './language'
import type { Account } from './use-account'

interface ConnectScreenProps {
  state: Exclude<AccountState, { step: 'signed-in' }>
  account: Account
}

/** Everything between the first launch and a working account, one step at a time. */
export function ConnectScreen({ state, account }: ConnectScreenProps) {
  const texts = useTexts()
  switch (state.step) {
    case 'key':
      return (
        <Connect icon={<Icon name="key" />} error={account.error}>
          <KeyForm problem={state.problem} onSave={account.saveKey} />
        </Connect>
      )
    case 'signed-out':
      return (
        <Connect error={account.error}>
          <h1>{texts.account.signIn.title}</h1>
          {state.problem ? (
            <ErrorNote error={texts.account.signIn.problems[state.problem]} />
          ) : (
            <p>{texts.account.signIn.hint}</p>
          )}
          <div className="actions">
            <button type="button" className="go" onClick={account.signIn}>
              {texts.account.signIn.start}
            </button>
            <button type="button" onClick={account.changeKey}>
              {texts.account.key.change}
            </button>
          </div>
        </Connect>
      )
    case 'connecting':
      return (
        <Connect error={account.error}>
          <h1 role="status">{texts.account.connecting}</h1>
          <Cancel account={account} />
        </Connect>
      )
    case 'qr':
      return (
        <Connect icon={<QrImage code={state.code} />} error={account.error}>
          <h1>{texts.account.signIn.scanTitle}</h1>
          <ol>
            {texts.account.signIn.scanSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <Cancel account={account} />
          {texts.account.signIn.trust.map((line) => (
            <p key={line} className="quiet">
              {line}
            </p>
          ))}
        </Connect>
      )
    case 'password':
      return (
        <Connect icon={<Icon name="key" />} error={account.error}>
          <PasswordForm state={state} account={account} />
        </Connect>
      )
  }
}

interface ConnectProps {
  icon?: ReactNode
  error: string | null
  children: ReactNode
}

function Connect({ icon = <Icon name="plane" />, error, children }: ConnectProps) {
  return (
    <Glass calm inside={icon}>
      <ErrorNote error={error} />
      {children}
    </Glass>
  )
}

function Cancel({ account }: { account: Account }) {
  const texts = useTexts()
  return (
    <div className="actions">
      <button type="button" onClick={account.cancelSignIn}>
        {texts.account.cancel}
      </button>
    </div>
  )
}

/** Always dark on white: phones do not read inverted codes well. */
function QrImage({ code: { size, path } }: { code: QrCode }) {
  const texts = useTexts()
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
  const texts = useTexts()
  const [password, setPassword] = useState('')
  const problemId = useId()
  return (
    <>
      <h1>{texts.account.password.title}</h1>
      <p>{texts.account.password.why}</p>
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
        {hint && <p className="quiet">{texts.account.password.hint(hint)}</p>}
        {wrong && (
          <p id={problemId} className="problem" role="alert">
            {texts.account.password.wrong}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="go" disabled={checking || !password}>
            {checking ? texts.account.password.checking : texts.account.password.send}
          </button>
          <button type="button" onClick={account.cancelSignIn}>
            {texts.account.cancel}
          </button>
        </div>
      </form>
    </>
  )
}
