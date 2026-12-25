import { useEffect, useState } from 'react'
import type { TelegramChat } from '../../core/telegram'
import type { AccountState } from '../../core/types'
import { texts } from '../../shared/texts'
import { ChatPicker } from './ChatPicker'
import { ConnectScreen } from './ConnectScreen'
import { DropZone } from './DropZone'
import { PlanScreen } from './PlanScreen'
import { AccountBar, ChatBar } from './TelegramBar'
import { useAccount, type Account } from './use-account'
import { useChat } from './use-chat'
import { UploadScreen } from './UploadScreen'
import { useFolder, type FolderError, type FolderState } from './use-folder'
import { useUpload, type Upload } from './use-upload'

export function App() {
  const folder = useFolder()
  const account = useAccount()
  const upload = useUpload()
  // The first launch starts with Telegram, but the plan can be seen without it.
  const [connecting, setConnecting] = useState(true)
  const { state } = account

  // The report stays on the screen even when the account is gone.
  if (upload.state.step !== 'idle') {
    return (
      <div className="page">
        {upload.error && <ErrorBanner error={{ message: upload.error }} />}
        <UploadScreen state={upload.state} onClose={upload.closeReport} />
        <Version />
      </div>
    )
  }

  if (connecting && state && state.step !== 'signed-in' && !isResuming(state)) {
    return (
      <div className="page">
        <AccountError account={account} />
        <ConnectScreen state={state} account={account} onLater={() => setConnecting(false)} />
        <Version />
      </div>
    )
  }

  if (state?.step === 'signed-in') {
    return <Workspace folder={folder} account={account} accountName={state.name} upload={upload} />
  }

  return (
    <DropZone onDrop={folder.drop}>
      <AccountError account={account} />
      {state && <AccountBar state={state} onConnect={() => setConnecting(true)} />}
      <FolderView {...folder} chat={null} onStart={upload.start} />
      <Version />
    </DropZone>
  )
}

interface WorkspaceProps {
  folder: FolderState
  account: Account
  accountName: string
  upload: Upload
}

/** The main screen with a working account: what is sent and where to. */
function Workspace({ folder, account, accountName, upload }: WorkspaceProps) {
  const chosen = useChat()
  const [picking, setPicking] = useState(false)

  if (picking) {
    return (
      <div className="page">
        <ChatPicker
          onPick={(chatId) => {
            chosen.select(chatId)
            setPicking(false)
          }}
          onBack={() => setPicking(false)}
        />
      </div>
    )
  }

  return (
    <DropZone onDrop={folder.drop}>
      <AccountError account={account} />
      <ChatBar
        accountName={accountName}
        chosen={chosen}
        onPick={() => setPicking(true)}
        onSignOut={account.signOut}
      />
      {upload.error && <ErrorBanner error={{ message: upload.error }} />}
      <FolderView {...folder} chat={chosen.ready} onStart={upload.start} />
      <Version />
    </DropZone>
  )
}

interface FolderViewProps extends FolderState {
  chat: TelegramChat | null
  onStart: (chatId: number) => void
}

function FolderView({ loading, folder, error, choose, chat, onStart }: FolderViewProps) {
  return (
    <>
      {error && <ErrorBanner error={error} />}
      {folder && (
        <PlanScreen folder={folder} chat={chat} onChooseAnother={choose} onStart={onStart} />
      )}
      {!folder && !loading && (
        <main className="center">
          <h1>{texts.folder.emptyTitle}</h1>
          <p>{texts.folder.emptyHint}</p>
          <button type="button" className="primary" onClick={choose}>
            {texts.folder.choose}
          </button>
        </main>
      )}
    </>
  )
}

function AccountError({ account }: { account: Account }) {
  return account.error && <ErrorBanner error={{ message: account.error }} />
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
