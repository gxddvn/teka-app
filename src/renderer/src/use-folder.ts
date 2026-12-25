import { useCallback, useEffect, useState } from 'react'
import type { FolderResult, OpenFolder } from '../../core/types'
import { texts } from '../../shared/texts'

export interface FolderError {
  message: string
  path?: string
}

export interface FolderState {
  /** True until the folder of the previous launch has been checked. */
  loading: boolean
  folder: OpenFolder | null
  error: FolderError | null
  choose: () => void
  drop: (files: readonly File[]) => void
}

/** The open root folder. A failed attempt shows an error and keeps the folder that was open. */
export function useFolder(): FolderState {
  const [loading, setLoading] = useState(true)
  const [folder, setFolder] = useState<OpenFolder | null>(null)
  const [error, setError] = useState<FolderError | null>(null)

  const show = useCallback((result: FolderResult | null) => {
    if (result === null) return
    if (result.ok) {
      // Always a new object: opening the same folder again must rescan it.
      setFolder({ path: result.path, name: result.name })
      setError(null)
    } else {
      setError({ message: texts.folder.problems[result.problem], path: result.path })
    }
  }, [])

  const fail = useCallback(() => setError({ message: texts.unexpectedError }), [])

  useEffect(() => {
    void window.teka
      .lastFolder()
      .then(show, fail)
      .finally(() => setLoading(false))
  }, [show, fail])

  const choose = useCallback(() => {
    void window.teka.chooseFolder().then(show, fail)
  }, [show, fail])

  const drop = useCallback(
    (files: readonly File[]) => {
      const [file] = files
      if (!file) return
      if (files.length > 1) setError({ message: texts.folder.dropOnlyOne })
      else void window.teka.openDroppedFolder(file).then(show, fail)
    },
    [show, fail],
  )

  return { loading, folder, error, choose, drop }
}
