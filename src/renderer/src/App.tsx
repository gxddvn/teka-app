import { useState } from 'react'
import type { AccountState } from '../../core/types'
import type { Texts } from '../../shared/texts'
import { ChatPicker } from './ChatPicker'
import { ConnectScreen } from './ConnectScreen'
import { ErrorNote } from './ErrorNote'
import { FinishedScreen } from './FinishedScreen'
import { Glass } from './Glass'
import { HomeScreen } from './HomeScreen'
import { Icon } from './Icon'
import { useTexts } from './language'
import { MovingScreen } from './MovingScreen'
import { PlanScreen } from './PlanScreen'
import { NoSpaceScreen, PreparingScreen } from './PreparingScreen'
import { useAccount, type Account } from './use-account'
import { useChat, type ChosenChat } from './use-chat'
import { useFolder, type FolderState } from './use-folder'
import { useWork, type Work } from './use-work'

/** Chooses the screen: first a working account, then one step of the work after another. */
export function App() {
  const account = useAccount()
  const work = useWork()
  const folder = useFolder(work.state?.step === 'idle')
  /** The owner asked to sign in from the report, which otherwise stays on the screen. */
  const [isSigningIn, setSigningIn] = useState(false)

  const { state } = account
  if (!state || !work.state) {
    return (
      <Glass calm inside={<Icon name="plane" />}>
        <ErrorNote error={account.error ?? work.error} />
      </Glass>
    )
  }

  // These two do not depend on the account: it may even be signed out in the middle.
  if (work.state.step === 'moving') {
    return (
      <MovingScreen
        state={work.state}
        error={work.error}
        onPause={work.pause}
        onResume={work.resume}
        onCancel={work.abandon}
      />
    )
  }
  const isSignedIn = state.step === 'signed-in'
  if (work.state.step === 'finished' && (isSignedIn || !isSigningIn)) {
    return (
      <FinishedScreen
        state={work.state}
        error={work.error}
        isSignedIn={isSignedIn}
        onSignIn={() => setSigningIn(true)}
        onRetry={() => {
          setSigningIn(false)
          work.retry()
        }}
        onShowFolder={work.showFolder}
        onClose={work.cancel}
      />
    )
  }

  if (state.step === 'signed-in') {
    return <Workspace account={account} name={state.name} folder={folder} work={work} />
  }
  if (isResuming(state) && work.state.step === 'idle') {
    return (
      <HomeScreen
        folder={folder}
        telegram={null}
        problem={work.state.problem}
        error={account.error ?? work.error}
        onPickChat={() => undefined}
        onSignOut={() => undefined}
        onShowLog={work.showLog}
        onStart={() => undefined}
        onGoOn={() => undefined}
      />
    )
  }
  return <ConnectScreen state={state} account={account} />
}

interface WorkspaceProps {
  account: Account
  name: string
  folder: FolderState
  work: Work
}

/** Everything that needs a working account. Remembers the chosen group from step to step. */
function Workspace({ account, name, folder, work }: WorkspaceProps) {
  const texts = useTexts()
  const chosen = useChat()
  const [isPicking, setPicking] = useState(false)

  switch (work.state?.step) {
    case 'preparing':
      return <PreparingScreen state={work.state} onCancel={work.cancel} />
    case 'no-space':
      return (
        <NoSpaceScreen state={work.state} onCheckAgain={work.prepareAgain} onBack={work.cancel} />
      )
    case 'plan':
      return (
        <PlanScreen
          plan={work.state.plan}
          chat={chosen.ready}
          error={work.error ?? findChatTrouble(chosen, texts)}
          onStart={work.begin}
          onBack={work.cancel}
        />
      )
    case 'idle':
      return isPicking ? (
        <ChatPicker
          onPick={(chatId) => {
            chosen.select(chatId)
            setPicking(false)
          }}
          onBack={() => setPicking(false)}
        />
      ) : (
        <HomeScreen
          folder={folder}
          telegram={{ chosen, accountName: name }}
          problem={work.state.problem}
          error={account.error ?? work.error}
          onPickChat={() => setPicking(true)}
          onSignOut={account.signOut}
          onShowLog={work.showLog}
          onStart={work.prepare}
          onGoOn={(chatId) => {
            if (chosen.chat?.id !== chatId) chosen.select(chatId)
            work.goOn()
          }}
        />
      )
    default:
      return null
  }
}

/** Why the plan cannot be sent to the group, although it could a moment ago. */
function findChatTrouble({ error, obstacle }: ChosenChat, texts: Texts): string | null {
  return error ?? (obstacle && texts.chat.obstacles[obstacle])
}

/** The saved session is on its way: no reason to ask the owner to sign in. */
function isResuming(state: AccountState): boolean {
  return state.step === 'connecting' && !state.signingIn
}
