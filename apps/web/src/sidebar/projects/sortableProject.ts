import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

/** A project row that can be dragged within its list: the section moves, and its header row starts the drag. */
export function useSortableProject(id: string, disabled = false) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled })
  return {
    ref: setNodeRef,
    listeners,
    isDragging,
    style: {
      transform: CSS.Translate.toString(transform),
      transition,
      opacity: isDragging ? 0.6 : undefined,
      zIndex: isDragging ? 3 : undefined,
    },
  }
}
