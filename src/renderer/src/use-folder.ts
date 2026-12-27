import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderContents, FolderProblem, FolderResult, OpenFolder } from '../../core/types'
import type { Texts } from '../../shared/texts'
import { useTexts } from './language'

export interface FolderError {
  message: string
  path?: string
}

export interface FolderState {
  /** True until the folder of the previous launch has been checked. */
  loading: boolean
  folder: (OpenFolder & { contents: FolderContents }) | null
  error: FolderError | null
  choose: () => void
  drop: (files: readonly File[]) => void
}

interface Trouble {
  problem: FolderProblem | 'only-one' | 'unexpected'
  path?: string
}

/**
 * The open root folder. A failed choice shows an error and keeps the folder that was open.
 * While `isShown`, the folder is looked at again every time the owner comes back to the window.
 */
export function useFolder(isShown: boolean): FolderState {
  const texts = useTexts()
  const [loading, setLoading] = useState(true)
  const [folder, setFolder] = useState<FolderState['folder']>(null)
  /** Something is wrong with the open folder itself. */
  const [loss, setLoss] = useState<Trouble | null>(null)
  /** The last choice did not work out. */
  const [mistake, setMistake] = useState<Trouble | null>(null)
  /** Only the newest request may change the screen. */
  const newest = useRef(0)

  useEffect(() => {
    if (!isShown) return
    const look = () => {
      const request = ++newest.current
      window.teka
        .lastFolder()
        .then(
          (result) => {
            if (request !== newest.current) return
            setFolder(result?.ok ? result : null)
            setLoss(result?.ok === false ? result : null)
          },
          () => setLoss({ problem: 'unexpected' }),
        )
        .finally(() => setLoading(false))
    }
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [isShown])

  const show = useCallback((answer: Promise<FolderResult | null>) => {
    const request = ++newest.current
    answer.then(
      (result) => {
        // Null: the owner has closed the dialog.
        if (result === null || request !== newest.current) return
        if (result.ok) {
          setFolder(result)
          setLoss(null)
        }
        setMistake(result.ok ? null : result)
      },
      () => setMistake({ problem: 'unexpected' }),
    )
  }, [])

  return {
    loading,
    folder,
    error: toError(mistake ?? loss, texts),
    choose: () => show(window.teka.chooseFolder()),
    drop: (files) => {
      const [file] = files
      if (!file) return
      if (files.length > 1) setMistake({ problem: 'only-one' })
      else show(window.teka.openDroppedFolder(file))
    },
  }
}

function toError(trouble: Trouble | null, texts: Texts): FolderError | null {
  if (!trouble) return null
  const { problem, path } = trouble
  const messages = {
    ...texts.folder.problems,
    'only-one': texts.folder.dropOnlyOne,
    unexpected: texts.unexpectedError,
  }
  return { message: messages[problem], ...(path === undefined ? {} : { path }) }
}
