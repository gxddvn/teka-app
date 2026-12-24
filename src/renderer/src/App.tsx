import { texts } from '../../shared/texts'
import { DropZone } from './DropZone'
import { useFolder, type FolderError } from './use-folder'

export function App() {
  const { loading, folder, error, choose, drop } = useFolder()

  return (
    <DropZone onDrop={drop}>
      {error && <ErrorBanner error={error} />}
      {folder ? (
        <header className="toolbar">
          <div className="toolbar-folder">
            <h1>{folder.name}</h1>
            <p className="path" title={folder.path}>
              {folder.path}
            </p>
          </div>
          <button type="button" onClick={choose}>
            {texts.folder.chooseAnother}
          </button>
        </header>
      ) : (
        !loading && (
          <main className="empty">
            <h1>{texts.folder.emptyTitle}</h1>
            <p>{texts.folder.emptyHint}</p>
            <button type="button" className="primary" onClick={choose}>
              {texts.folder.choose}
            </button>
          </main>
        )
      )}
    </DropZone>
  )
}

function ErrorBanner({ error }: { error: FolderError }) {
  return (
    <div className="banner" role="alert">
      <p>{error.message}</p>
      {error.path && <p className="path">{error.path}</p>}
    </div>
  )
}
