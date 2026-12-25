import { useEffect, useState } from 'react'
import { texts } from '../../shared/texts'
import { DropZone } from './DropZone'
import { PlanScreen } from './PlanScreen'
import { useFolder, type FolderError } from './use-folder'

export function App() {
  const { loading, folder, error, choose, drop } = useFolder()

  return (
    <DropZone onDrop={drop}>
      {error && <ErrorBanner error={error} />}
      {folder && <PlanScreen folder={folder} onChooseAnother={choose} />}
      {!folder && !loading && (
        <main className="center">
          <h1>{texts.folder.emptyTitle}</h1>
          <p>{texts.folder.emptyHint}</p>
          <button type="button" className="primary" onClick={choose}>
            {texts.folder.choose}
          </button>
        </main>
      )}
      <Version />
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

function Version() {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    // Only a small label: without it the app works the same.
    window.teka.appInfo().then(
      (info) => setVersion(info.version),
      () => undefined,
    )
  }, [])
  return <footer className="version">{version && texts.version(version)}</footer>
}
