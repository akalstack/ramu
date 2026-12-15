import type { ReactNode } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from 'cn'
import { DragHandle } from '../components/drag-handle'
import { t, useLanguage } from '../i18n'

/** Rows the person can drag into their own order; `onMove` names the row dragged and the one it was dropped on. */
export function SortableList({
  ids,
  onMove,
  children,
}: {
  ids: string[]
  onMove: (from: string, to: string) => void
  children: ReactNode
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onMove(String(active.id), String(over.id))
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  )
}

/**
 * One draggable row, or a chat with what lists under it. Its handle sits over the row's left edge and shows on hover
 * and focus, so rows keep their width; a click anywhere else still opens the row.
 */
export function SortableItem({
  id,
  title,
  disabled = false,
  children,
}: {
  id: string
  title: string
  /** A row that lists here but stays where it is, such as a done thread. */
  disabled?: boolean
  children: ReactNode
}) {
  useLanguage()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  return (
    <div
      ref={setNodeRef}
      // Translate only: a tall item dragged past short ones must not be stretched to their size.
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('group/sort relative flex flex-col gap-0.5', isDragging && 'z-10 opacity-80')}
    >
      {children}
      {!disabled && (
        <DragHandle
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t('Move {0}', { 0: title })}
          title={t('Drag to reorder')}
          className="absolute top-1.5 -left-1 w-3 bg-(--row-hover) opacity-0 group-hover/sort:opacity-100 focus-visible:opacity-100"
        />
      )}
    </div>
  )
}
