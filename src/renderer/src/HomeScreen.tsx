import { useEffect, useState, type ReactNode } from 'react'
import type { UnfinishedUpload, WorkProblem } from '../../core/types'
import { DropZone } from './DropZone'
import { ErrorNote } from './ErrorNote'
import { Glass } from './Glass'
import { Icon, type IconName } from './Icon'
import { useTexts } from './language'
import type { ChosenChat } from './use-chat'
import type { FolderState } from './use-folder'
import { useUnfinished } from './use-unfinished'

interface HomeScreenProps {
  folder: FolderState
  /** Null while the saved session is still on its way. */
  telegram: { chosen: ChosenChat; accountName: string } | null
  /** Why the folder was not prepared the last time. */
  problem: WorkProblem | null
  error: string | null
  onPickChat: () => void
  onSignOut: () => void
  onShowLog: () => void
  onStart: (chatId: number) => void
  /** Goes on with what was not finished, in the group where it was started. */
  onGoOn: (chatId: number) => void
}

/** The start of every work: from which folder and to which group. */
export function HomeScreen({
  folder: { loading, folder, error: folderError, choose, drop },
  telegram,
  problem,
  error,
  onPickChat,
  onSignOut,
  onShowLog,
  onStart,
  onGoOn,
}: HomeScreenProps) {
  const texts = useTexts()
  const contents = folder?.contents
  const isEmpty = contents ? contents.archives + contents.folders + contents.files === 0 : false
  const chat = telegram?.chosen.ready ?? null
  const canStart = folder !== null && !isEmpty && chat !== null
  const unfinished = useUnfinished(folder)

  return (
    <DropZone onDrop={drop}>
      <Glass
        calm
        inside={
          <>
            <Icon name="folder" />
            <p>
              {!contents
                ? !loading && texts.home.dropFolder
                : isEmpty
                  ? texts.home.nothingWaits
                  : texts.home.waiting(contents)}
            </p>
          </>
        }
      >
        <h1>{texts.home.title}</h1>
        <ErrorNote error={error} />
        {/* The folder itself has a newer word about the same trouble. */}
        <ErrorNote error={folderError ?? (problem && texts.home.problems[problem])} />
        {unfinished && (
          <Unfinished
            upload={unfinished}
            isReady={telegram !== null && !telegram.chosen.loading}
            onGoOn={() => onGoOn(unfinished.chatId)}
          />
        )}
        <Pick
          icon="folder"
          label={texts.home.from}
          title={folder?.name ?? (loading ? '' : texts.home.noFolder)}
          note={folder?.path ?? (loading ? null : texts.home.noFolderHint)}
        >
          <button type="button" onClick={choose}>
            {folder ? texts.home.change : texts.folder.choose}
          </button>
        </Pick>
        {telegram ? (
          <ChatPick chosen={telegram.chosen} onPick={onPickChat} />
        ) : (
          <Pick icon="plane" label={texts.home.to} title={texts.account.connecting} isStatus />
        )}
        <p className="quiet">{unfinished ? texts.home.remembers : texts.home.safe}</p>
        <div className="actions">
          <button
            type="button"
            className={unfinished ? undefined : 'go'}
            disabled={!canStart}
            onClick={() => chat && onStart(chat.id)}
          >
            {texts.home.start}
          </button>
        </div>
        <footer>
          {telegram && (
            <>
              <span>{texts.account.signedInAs(telegram.accountName)}</span>
              <button type="button" className="link" onClick={onSignOut}>
                {texts.account.signOut}
              </button>
            </>
          )}
          <button type="button" className="link" title={texts.logHint} onClick={onShowLog}>
            {texts.log}
          </button>
          <Version />
        </footer>
      </Glass>
    </DropZone>
  )
}

interface UnfinishedProps {
  upload: UnfinishedUpload
  isReady: boolean
  onGoOn: () => void
}

/** Stands above everything else: this is what the owner has most likely come back for. */
function Unfinished({ upload, isReady, onGoOn }: UnfinishedProps) {
  const texts = useTexts()
  const { chatTitle, fileCount, sentFiles } = upload
  return (
    <section className="pane pick" aria-label={texts.home.unfinished}>
      <div>
        <span>{texts.home.unfinished}</span>
        <b>{chatTitle ?? texts.home.unfinishedInGroup}</b>
        <span>{texts.home.unfinishedFiles(sentFiles, fileCount)}</span>
      </div>
      <button type="button" className="go" disabled={!isReady} onClick={onGoOn}>
        {texts.home.goOn}
      </button>
    </section>
  )
}

function ChatPick({ chosen, onPick }: { chosen: ChosenChat; onPick: () => void }) {
  const texts = useTexts()
  const { loading, chat, error, obstacle } = chosen
  const trouble = error ?? (obstacle && texts.chat.obstacles[obstacle])
  if (loading) {
    return <Pick icon="plane" label={texts.home.to} title={texts.chat.loading} isStatus />
  }
  return (
    <Pick
      icon="plane"
      label={texts.home.to}
      title={chat?.title ?? texts.chat.none}
      note={trouble ? null : chat ? texts.chat.fits : texts.chat.noneHint}
      trouble={
        trouble && (
          <>
            <ErrorNote error={trouble} />
            <button type="button" onClick={chosen.refresh}>
              {error ? texts.chat.retry : texts.chat.checkAgain}
            </button>
          </>
        )
      }
    >
      <button type="button" onClick={onPick}>
        {chat ? texts.home.change : texts.chat.choose}
      </button>
    </Pick>
  )
}

interface PickProps {
  icon: IconName
  label: string
  title: string
  note?: string | null
  trouble?: ReactNode
  /** The title tells what is going on now. */
  isStatus?: boolean
  children?: ReactNode
}

function Pick({ icon, label, title, note, trouble, isStatus = false, children }: PickProps) {
  return (
    <section className="pane pick" aria-label={label}>
      <Icon name={icon} />
      <div>
        <span>{label}</span>
        <b {...(isStatus ? { role: 'status' } : {})}>{title}</b>
        {note && <span className="path">{note}</span>}
        {trouble}
      </div>
      {children}
    </section>
  )
}

function Version() {
  const texts = useTexts()
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    // Only a small label: without it the app works the same.
    window.teka.appInfo().then(
      (info) => setVersion(info.version),
      () => undefined,
    )
  }, [])
  return version && <span className="version">{texts.version(version)}</span>
}
