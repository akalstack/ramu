import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { StatusGlyph } from '@/components/status-glyph'
import { createPortal } from 'react-dom'
import type { Section } from '@ramu/shared/sections'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { RowButton } from '@/components/row-button'
import { cn } from 'cn'
import { keptView } from '../lib/keptView'

/** The column a list is drawn into. */
const ColumnCtx = createContext<HTMLElement | null>(null)
/** Whether the section around this is the one on screen. */
const ActiveCtx = createContext(true)

/** Whether the section this is in is the one on screen; a section left stays mounted, hidden. */
export const useSectionActive = () => useContext(ActiveCtx)

/** The column's element; a `SectionList` inside portals its rows into it. */
export function ListColumnProvider({ column, children }: { column: HTMLElement | null; children: ReactNode }) {
  return <ColumnCtx.Provider value={column}>{children}</ColumnCtx.Provider>
}

/**
 * One section, kept mounted once it has been shown so its selection, filters and the scroll of its list are where the
 * person left them when they come back. Its center hides while another section is on screen.
 */
export function SectionMount({
  section,
  active,
  children,
}: {
  section: Section
  active: boolean
  children: ReactNode
}) {
  const [shown, setShown] = useState(active)
  if (active && !shown) setShown(true)
  if (!shown) return null
  return (
    <ActiveCtx.Provider value={active}>
      {section === 'threads' ? (
        // `contents` lets the start screen take the task area's own flex row as a thread pane does.
        <div className={active ? 'contents' : 'hidden'}>{children}</div>
      ) : (
        <div className="min-h-0 min-w-0 flex-1" {...keptView(active)}>
          {children}
        </div>
      )}
    </ActiveCtx.Provider>
  )
}

/** A list drawn into the column around it, in its own scroll area. */
export function SectionList({ label, children }: { label: string; children: ReactNode }) {
  const column = useContext(ColumnCtx)
  if (!column) return null
  return createPortal(
    <section aria-label={label} className="section-list flex min-h-0 min-w-0 flex-1 flex-col">
      <OverlayScrollArea className="mt-2 min-h-0 flex-1">
        <div className="flex flex-col gap-0.5 px-2 pt-0.5 pb-4">{children}</div>
      </OverlayScrollArea>
    </section>,
    column,
  )
}

/**
 * A row in a section's list, styled as a thread row: a title, one line of status under it, and a dot when it waits on
 * the person (red) or has news not seen yet (grey, with a bolder title). `depth` indents it under the row it belongs to.
 */
export function ListRow({
  icon,
  title,
  status,
  trailing,
  attention = false,
  unread = false,
  selected = false,
  depth = 0,
  className,
  ...props
}: Omit<ComponentProps<typeof RowButton>, 'title'> & {
  icon?: ReactNode
  title: ReactNode
  status?: ReactNode
  trailing?: ReactNode
  attention?: boolean
  unread?: boolean
  selected?: boolean
  depth?: number
}) {
  return (
    <RowButton
      {...props}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        // Hover is a lighter fill than the open row's, so a row under the pointer never reads as a second open one.
        'list-row relative items-center gap-2 rounded-(--radius-s) py-1 pr-2 text-body leading-5 hover:bg-(--row-hover) hover:text-foreground',
        status ? 'min-h-11' : 'min-h-[30px]',
        selected && 'bg-(--row-selected) text-foreground hover:bg-(--row-selected-hover)',
        className,
      )}
      style={{ paddingLeft: 8 + depth * 16 }}
    >
      {icon && (
        <span className="flex size-4 flex-none items-center justify-center text-muted-foreground [&_svg]:size-3.5">
          {icon}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn('min-w-0 flex-1 truncate', unread && !attention && 'font-medium text-foreground')}>
            {title}
          </span>
          {trailing}
          {attention && <StatusGlyph status="needs-you" size={12} label={null} />}
        </span>
        {status && <span className="truncate text-caption text-muted-foreground">{status}</span>}
      </span>
    </RowButton>
  )
}
