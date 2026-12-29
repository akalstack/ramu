import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
} from '@dnd-kit/core'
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
 * thread row (`data-task-row`) and a group's heading (`data-group-heading`) are themselves buttons and fill the block, so
 * they are what a drag starts on.
 */
class RowPointerSensor extends PointerSensor {
  static override activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent, currentTarget }: ReactPointerEvent) => {
        if (!nativeEvent.isPrimary || nativeEvent.button !== 0) return false
        const target = nativeEvent.target
        const pressed = target instanceof Element ? target.closest(INTERACTIVE) : null
        return !pressed || !currentTarget.contains(pressed) || pressed.matches('[data-task-row], [data-group-heading]')
      },
    },
  ]
}

/** What a group's heading is dragged and dropped on as, beside the rows' own ids. */
const GROUP_ID = 'group:'
export const groupDragId = (groupId: string) => GROUP_ID + groupId
/** The group a drag names, or null for a row. */
export const draggedGroup = (id: string) => (id.startsWith(GROUP_ID) ? id.slice(GROUP_ID.length) : null)
/** The list of rows in no group, where it has no row to drop on. */
export const NO_GROUP_ID = 'no-group'

/** A heading is only ever dropped on another heading: its place is among the groups. */
const nearest: CollisionDetection = (args) =>
  closestCenter(
    draggedGroup(String(args.active.id)) === null
      ? args
      : {
          ...args,
          droppableContainers: args.droppableContainers.filter(({ id }) => draggedGroup(String(id)) !== null),
        },
  )

/** Lists whose rows can be dragged within and between them; `onMove` names what was dragged and what it was dropped on. */
export function SortableArea({
  onMove,
  children,
}: {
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
      collisionDetection={nearest}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onMove(String(active.id), String(over.id))
      }}
    >
      {children}
    </DndContext>
  )
}

/** The same array while it holds the same ids: a new one draws every row of the list again. */
function useSteadyIds(ids: string[]): string[] {
  const [kept, setKept] = useState(ids)
  const same = kept.length === ids.length && kept.every((id, index) => id === ids[index])
  if (!same) setKept(ids)
  return same ? kept : ids
}

const noStrategy = () => null

/** One list of an area. The rows make room for the one dragged; headings stay, as their own rows lie between them. */
export function SortableRows({
  ids,
  headings = false,
  children,
}: {
  ids: string[]
  headings?: boolean
  children: ReactNode
}) {
  return (
    <SortableContext items={useSteadyIds(ids)} strategy={headings ? noStrategy : verticalListSortingStrategy}>
      {children}
    </SortableContext>
  )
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
  return (
    <SortableArea onMove={onMove}>
      <SortableRows ids={ids}>{children}</SortableRows>
    </SortableArea>
  )
}

/** Where a project is dropped to leave its group while every project is in one, so no row is there to drop it on. */
export function NoGroupDrop() {
  const { setNodeRef, isOver } = useDroppable({ id: NO_GROUP_ID })
  return <div ref={setNodeRef} aria-hidden className={cn('h-2 rounded-(--radius-xs)', isOver && 'bg-(--row-hover)')} />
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
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
    activeIndex,
  } = useSortable({ id, disabled })
  const heading = draggedGroup(id) !== null
  // Its own list makes room for a row; one from another list, and a heading, show where they would land.
  const lands = isOver && !isDragging && (heading || activeIndex < 0)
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
        lands &&
          (heading
            ? 'bg-(--row-hover)'
            : 'before:pointer-events-none before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-ring'),
        isDragging &&
          'z-10 cursor-grabbing opacity-90 shadow-lg ring-1 ring-border/60 after:pointer-events-none after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-ring',
      )}
    >
      {children}
    </div>
  )
}
