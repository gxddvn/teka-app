import { useEffect, useState } from 'react'
import type { WorkState } from '../../core/types'
import { texts } from '../../shared/texts'

export interface Work {
  /** Null until main has answered for the first time. */
  state: WorkState | null
  error: string | null
  prepare: (chatId: number) => void
  prepareAgain: () => void
  /** Goes on with the unfinished upload of the open folder. */
  goOn: () => void
  /** Back to the start from any step except the sending. */
  cancel: () => void
  /** `isAgain`: also what is in Telegram already. */
  begin: (chatId: number, isAgain: boolean) => void
  pause: () => void
  resume: () => void
  /** Stops the sending; main asks the owner first. */
  abandon: () => void
  retry: () => void
  showFolder: () => void
  showLog: () => void
}

/** Follows the work in main. It goes on by itself, whatever the window shows. */
export function useWork(): Work {
  const [state, setState] = useState<WorkState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let hasEvent = false
    const unsubscribe = window.teka.onWorkState((next) => {
      hasEvent = true
      setState(next)
      setError(null)
    })
    window.teka.workState().then(
      // An event that came first is newer than this answer.
      (first) => {
        if (!hasEvent) setState(first)
      },
      () => setError(texts.unexpectedError),
    )
    return unsubscribe
  }, [])

  const ask = (action: Promise<unknown>) => {
    action.catch(() => setError(texts.unexpectedError))
  }

  return {
    state,
    error,
    prepare: (chatId) => ask(window.teka.prepare(chatId)),
    prepareAgain: () => ask(window.teka.prepareAgain()),
    goOn: () => ask(window.teka.goOn()),
    cancel: () => ask(window.teka.cancelWork()),
    begin: (chatId, isAgain) => ask(window.teka.beginUpload(chatId, isAgain)),
    pause: () => ask(window.teka.pauseUpload()),
    resume: () => ask(window.teka.resumeUpload()),
    abandon: () => ask(window.teka.abandonUpload()),
    retry: () => ask(window.teka.retryUpload()),
    showFolder: () => ask(window.teka.showWorkFolder()),
    showLog: () => ask(window.teka.showLog()),
  }
}
