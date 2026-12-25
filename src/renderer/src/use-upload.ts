import { useEffect, useState } from 'react'
import type { UploadState } from '../../core/types'
import { texts } from '../../shared/texts'

export interface Upload {
  state: UploadState
  error: string | null
  start: (chatId: number) => void
  closeReport: () => void
}

/** Follows the upload in main. It goes on by itself, whatever the window shows. */
export function useUpload(): Upload {
  const [state, setState] = useState<UploadState>({ step: 'idle' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let hasEvent = false
    const unsubscribe = window.teka.onUploadState((next) => {
      hasEvent = true
      setState(next)
      setError(null)
    })
    window.teka.uploadState().then(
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
    start: (chatId) => ask(window.teka.startUpload(chatId)),
    closeReport: () => ask(window.teka.closeReport()),
  }
}
