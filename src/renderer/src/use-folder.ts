import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderContents, FolderResult, OpenFolder } from '../../core/types'
import { texts } from '../../shared/texts'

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

/**
 * The open root folder. A failed choice shows an error and keeps the folder that was open.
 * While `isShown`, the folder is looked at again every time the owner comes back to the window.
 */
export function useFolder(isShown: boolean): FolderState {
  const [loading, setLoading] = useState(true)
  const [folder, setFolder] = useState<FolderState['folder']>(null)
  /** Something is wrong with the open folder itself. */
  const [loss, setLoss] = useState<FolderError | null>(null)
  /** The last choice did not work out. */
  const [mistake, setMistake] = useState<FolderError | null>(null)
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
            setLoss(result?.ok === false ? toError(result) : null)
          },
          () => setLoss({ message: texts.unexpectedError }),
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
        setMistake(result.ok ? null : toError(result))
      },
      () => setMistake({ message: texts.unexpectedError }),
    )
  }, [])

  return {
    loading,
    folder,
    error: mistake ?? loss,
    choose: () => show(window.teka.chooseFolder()),
    drop: (files) => {
      const [file] = files
      if (!file) return
      if (files.length > 1) setMistake({ message: texts.folder.dropOnlyOne })
      else show(window.teka.openDroppedFolder(file))
    },
  }
}

function toError({ path, problem }: Extract<FolderResult, { ok: false }>): FolderError {
  return { message: texts.folder.problems[problem], path }
}
