import { useEffect, useState } from 'react'
import type { UnfinishedUpload } from '../../core/types'
import type { FolderState } from './use-folder'

/** What an earlier launch has not finished in the open folder. Looked up with the folder itself. */
export function useUnfinished(folder: FolderState['folder']): UnfinishedUpload | null {
  const [answer, setAnswer] = useState<{ path: string; upload: UnfinishedUpload | null } | null>(
    null,
  )

  useEffect(() => {
    if (!folder) return
    let active = true
    window.teka.unfinishedUpload().then(
      (upload) => {
        if (active) setAnswer({ path: folder.path, upload })
      },
      // Main has written down why. The folder can still be prepared, and nothing goes twice.
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [folder])

  return folder && answer?.path === folder.path ? answer.upload : null
}
