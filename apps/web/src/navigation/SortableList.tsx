import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'

const INTERACTIVE =
  'button, a, input, textarea, select, summary, [role="button"], [role="menuitem"], [contenteditable="true"], [data-no-drag]'

/**
 * Starts a drag from anywhere on a row except its own buttons, links and fields, so they keep clicking and typing. The
 * thread row (`data-task-row`) is itself a button and fills the block, so it is what a drag starts on.
 */
class RowPointerSensor extends PointerSensor {
  static override activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent, currentTarget }: ReactPointerEvent) => {
        if (!nativeEvent.isPrimary || nativeEvent.button !== 0) return false
        const target = nativeEvent.target
        const pressed = target instanceof Element ? target.closest(INTERACTIVE) : null
        return !pressed || !currentTarget.contains(pressed) || pressed.matches('[data-task-row]')
      },
    },
  ]
}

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
    useSensor(RowPointerSensor, { activationConstraint: { distance: 5 } }),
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
 * One draggable row, or a chat with what lists under it. The whole block is the drag source: a click still opens the
 * row, a drag starts after a few pixels, and its buttons stay buttons. Focus the block and press Space, then the arrow
 * keys, to move it by keyboard.
 */
export function SortableItem({
  id,
  title,
  disabled = false,
  byKeyboard = true,
  children,
}: {
  id: string
  title: string
  /** A row that lists here but stays where it is, such as a done thread. */
  disabled?: boolean
  /** Whether the block is a stop of its own for the keyboard, on top of the row in it. */
  byKeyboard?: boolean
  children: ReactNode
}) {
  useLanguage()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  const setRef = (node: HTMLDivElement | null) => {
    setNodeRef(node)
    setActivatorNodeRef(node)
  }
  return (
    <div
      ref={setRef}
      {...(disabled ? {} : { ...attributes, ...listeners })}
      {...(byKeyboard ? {} : { tabIndex: undefined, 'aria-describedby': undefined, 'aria-roledescription': undefined })}
      role={disabled || !byKeyboard ? undefined : 'group'}
      aria-label={disabled || !byKeyboard ? undefined : t('Move {0}', { 0: title })}
      // Translate only: a tall item dragged past short ones must not be stretched to their size.
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'group/sort relative flex flex-col gap-0.5 rounded-(--radius-xs) outline-none focus-visible:ring-1 focus-visible:ring-ring motion-reduce:transition-none',
        !disabled && 'cursor-grab',
        isDragging &&
          'z-10 cursor-grabbing opacity-90 shadow-lg ring-1 ring-border/60 after:pointer-events-none after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-ring',
      )}
    >
      {children}
    </div>
  )
}
