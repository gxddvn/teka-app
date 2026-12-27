import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useTexts } from './language'

interface DropZoneProps {
  onDrop: (files: readonly File[]) => void
  children: ReactNode
}

/** The whole window accepts a folder, so the owner does not have to aim. */
export function DropZone({ onDrop, children }: DropZoneProps) {
  const texts = useTexts()
  const [active, setActive] = useState(false)
  // Enter and leave also fire for every child element, so count the depth.
  const depth = useRef(0)

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  return (
    <div
      className="drop-zone"
      data-testid="drop-zone"
      onDragEnter={(event) => {
        if (!hasFiles(event)) return
        depth.current += 1
        setActive(true)
      }}
      onDragLeave={(event) => {
        if (!hasFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setActive(false)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        depth.current = 0
        setActive(false)
        onDrop([...event.dataTransfer.files])
      }}
    >
      {children}
      {active && <div className="drop-overlay">{texts.folder.dropHere}</div>}
    </div>
  )
}
