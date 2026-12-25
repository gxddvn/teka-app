import { useEffect, useState } from 'react'
import type { AccountState } from '../../core/types'
import { texts } from '../../shared/texts'
import { ConnectScreen } from './ConnectScreen'
import { DropZone } from './DropZone'
import { PlanScreen } from './PlanScreen'
import { TelegramBar } from './TelegramBar'
import { useAccount } from './use-account'
import { useFolder, type FolderError } from './use-folder'

export function App() {
  const { loading, folder, error, choose, drop } = useFolder()
  const account = useAccount()
  // The first launch starts with Telegram, but the plan can be seen without it.
  const [connecting, setConnecting] = useState(true)
  const { state } = account
  const accountError = account.error && <ErrorBanner error={{ message: account.error }} />

  if (connecting && state && state.step !== 'signed-in' && !isResuming(state)) {
    return (
      <div className="page">
        {accountError}
        <ConnectScreen state={state} account={account} onLater={() => setConnecting(false)} />
        <Version />
      </div>
    )
  }

  return (
    <DropZone onDrop={drop}>
      {error && <ErrorBanner error={error} />}
      {accountError}
      {state && (
        <TelegramBar
          state={state}
          onConnect={() => setConnecting(true)}
          onSignOut={account.signOut}
        />
      )}
      {folder && <PlanScreen folder={folder} onChooseAnother={choose} />}
      {!folder && !loading && (
        <main className="center">
          <h1>{texts.folder.emptyTitle}</h1>
          <p>{texts.folder.emptyHint}</p>
          <button type="button" className="primary" onClick={choose}>
            {texts.folder.choose}
          </button>
        </main>
      )}
      <Version />
    </DropZone>
  )
}

/** The saved session is on its way: no reason to take the plan off the screen. */
function isResuming(state: AccountState): boolean {
  return state.step === 'connecting' && !state.signingIn
}

function ErrorBanner({ error }: { error: FolderError }) {
  return (
    <div className="banner" role="alert">
      <p>{error.message}</p>
      {error.path && <p className="path">{error.path}</p>}
    </div>
  )
}

function Version() {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    // Only a small label: without it the app works the same.
    window.teka.appInfo().then(
      (info) => setVersion(info.version),
      () => undefined,
    )
  }, [])
  return <footer className="version">{version && texts.version(version)}</footer>
}
