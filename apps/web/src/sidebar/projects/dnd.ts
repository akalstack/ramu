import { useState } from 'react'
import type { useAddProject } from '../../workspace/addProject'

const hasFiles = (event: React.DragEvent) => event.dataTransfer.types.includes('Files')

/** Folders dropped from Finder, added as projects on the host `addProject` adds to. */
export function useFolderDrop(addProject: ReturnType<typeof useAddProject>) {
  // Finder drops are OS drags, which dnd-kit's pointer sensors never see, so they stay on the native events.
  const [folderOver, setFolderOver] = useState(false)
  const onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event) || addProject.busy) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setFolderOver(true)
  }
  const onDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFolderOver(false)
  }
  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    setFolderOver(false)
    void addProject.addDropped([...event.dataTransfer.files])
  }
  return { folderOver, onDragOver, onDragLeave, onDrop }
}
