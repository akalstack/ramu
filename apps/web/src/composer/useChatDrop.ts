import { useState, type DragEvent } from 'react'
import { FILE_DRAG_TYPE } from './ComposerSuggestions'

/**
 * Files or Explorer entries dropped anywhere on a conversation go to its message box, which listens for them. `area`
 * goes on the element that takes the drop, around that message box.
 */
export function useChatDrop() {
  const [dropping, setDropping] = useState(false)
  const area = {
    'data-chat-drop': '',
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes(FILE_DRAG_TYPE) || event.dataTransfer.types.includes('Files')) {
        event.preventDefault()
        setDropping(true)
      }
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false)
    },
    onDrop: (event: DragEvent) => {
      setDropping(false)
      // A drop on the message box is already handled by the box itself.
      if ((event.target as Element).closest?.('.composer')) return
      const dragged = event.dataTransfer.getData(FILE_DRAG_TYPE),
        files = [...event.dataTransfer.files]
      if (!dragged && !files.length) return
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('ramu:chat-drop', { detail: { root: event.currentTarget, dragged, files } }))
    },
  }
  return { dropping, area }
}
