import type { ComponentType, KeyboardEvent, KeyboardEventHandler, PointerEventHandler } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from 'cn'
import { Check } from '@/icons'
import { Button } from '@/components/desktop-button'
import { DragHandle } from '@/components/drag-handle'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { t, useLanguage } from '../i18n'
import type { MovablePlace, SidebarLayout } from './sidebarRows'

export interface CustomizeItem {
  label: string
  Icon: ComponentType<{ size?: number; strokeWidth?: number }>
}

/**
 * The Customize sidebar panel: a popover under the sidebar's header listing the places the person can show, hide and
 * reorder. Each row is a round check, the place's icon and name, and a grip on the right; the whole row drags. Changes
 * apply to the sidebar behind it at once. Done, Escape or a click outside closes it and focus goes back to the opener.
 */
export function CustomizeSidebar({
  open,
  onOpenChange,
  anchor,
  returnFocus,
  layout,
  items,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The element the panel hangs under. */
  anchor: () => Element | null
  /** The element focus returns to when the panel closes. */
  returnFocus: () => HTMLElement | null
  layout: SidebarLayout
  items: Record<MovablePlace, CustomizeItem>
}) {
  useLanguage()
  const { order, rows, toggle, move } = layout
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={4}
        anchor={anchor}
        finalFocus={() => returnFocus()}
        aria-label={t('Customize sidebar')}
        className="customize-sidebar w-[min(17rem,calc(100vw-1rem))] gap-1 rounded-(--radius-m) p-2"
      >
        <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-1.5">
          <h2 className="text-control font-normal text-muted-foreground">{t('Customize sidebar')}</h2>
          <Button
            variant="ghost"
            className="h-auto min-h-0 rounded-(--radius-xs) border-transparent bg-transparent px-1.5 py-0.5 text-control font-medium text-primary hover:bg-(--row-hover)"
            onClick={() => onOpenChange(false)}
          >
            {t('Done')}
          </Button>
        </div>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (over && active.id !== over.id) move(active.id as MovablePlace, over.id as MovablePlace)
          }}
        >
          <SortableContext items={[...order]} strategy={verticalListSortingStrategy}>
            <ul className="m-0 flex list-none flex-col p-0" aria-label={t('Sidebar items')}>
              {order.map((place, at) => (
                <CustomizeRow
                  key={place}
                  place={place}
                  item={items[place]}
                  shown={rows.includes(place)}
                  onToggle={() => toggle(place)}
                  onShift={(by) => {
                    const to = order[at + by]
                    if (to) move(place, to)
                  }}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      </PopoverContent>
    </Popover>
  )
}

function CustomizeRow({
  place,
  item,
  shown,
  onToggle,
  onShift,
}: {
  place: MovablePlace
  item: CustomizeItem
  shown: boolean
  onToggle: () => void
  /** Moves the row by one place, up (-1) or down (1). */
  onShift: (by: -1 | 1) => void
}) {
  const { Icon } = item
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: place,
  })
  const label = t(item.label)
  const onKeyDown = (event: KeyboardEvent) => {
    // Alt+↑/↓ moves the row without leaving the toggle; plain arrows stay with the list's own keyboard handling.
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    onShift(event.key === 'ArrowUp' ? -1 : 1)
  }
  return (
    <li
      ref={setNodeRef}
      data-place={place}
      // The whole row starts a drag; a click without movement still reaches the toggle.
      onPointerDown={listeners?.onPointerDown as PointerEventHandler<HTMLLIElement> | undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'relative flex h-11 items-center gap-1 rounded-(--radius-row) hover:bg-(--row-hover) motion-reduce:transition-none',
        isDragging && 'z-10 bg-(--row-hover) shadow-md',
      )}
    >
      <Button
        variant="ghost"
        role="checkbox"
        aria-checked={shown}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        title={t('Alt+↑ or Alt+↓ to reorder')}
        className="h-full min-h-0 min-w-0 flex-1 justify-start gap-2.5 rounded-(--radius-row) border-transparent bg-transparent px-2 text-left text-control font-normal text-foreground hover:bg-transparent"
        onClick={onToggle}
        onKeyDown={onKeyDown}
      >
        <span
          aria-hidden="true"
          className={cn(
            'grid size-5 flex-none place-items-center rounded-full border transition-colors motion-reduce:transition-none',
            shown ? 'border-transparent [background:var(--primary)] [color:var(--primary-ink)]' : 'border-line',
          )}
        >
          {shown && <Check size={12} strokeWidth={2.5} />}
        </span>
        <span className="grid size-[18px] flex-none place-items-center text-muted-foreground">
          <Icon size={15} strokeWidth={1.6} />
        </span>
        <span className="min-w-0 truncate">{label}</span>
      </Button>
      <DragHandle
        ref={setActivatorNodeRef}
        {...attributes}
        // Only the keyboard half of dnd-kit's listeners: the row already carries the pointer half.
        onKeyDown={listeners?.onKeyDown as KeyboardEventHandler<HTMLButtonElement> | undefined}
        aria-label={t('Move {0}', { 0: label })}
        title={t('Drag to reorder')}
        className="mr-1 h-8 w-6"
      />
    </li>
  )
}
