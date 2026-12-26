import type { FolderError } from './use-folder'

/** Something went wrong, and the owner has to know. */
export function ErrorNote({ error }: { error: FolderError | string | null }) {
  if (!error) return null
  const { message, path } = typeof error === 'string' ? { message: error } : error
  return (
    <div className="problem" role="alert">
      <p>{message}</p>
      {path && <p className="path">{path}</p>}
    </div>
  )
}
