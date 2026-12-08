import { createContext, useContext, useState, type ComponentProps, type HTMLAttributes, type ReactNode } from 'react'
import { StatusGlyph } from '@/components/status-glyph'
import { createPortal } from 'react-dom'
import type { Section } from '@ramu/shared/sections'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { RowButton } from '@/components/row-button'
import { cn } from 'cn'
import { t } from '../i18n'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { Collapse } from '../sidebar/projects/Collapse'
import { useSharedSidebarSection } from '../sidebar/projects/sidebarExpansion'

/** The shell's list column, which every section's list is drawn into. */
const ColumnCtx = createContext<HTMLElement | null>(null)
/** Whether the section around a list is the one on screen. */
const ActiveCtx = createContext(true)

/** The list column's element; sections portal their lists into it. */
export function ListColumnProvider({ column, children }: { column: HTMLElement | null; children: ReactNode }) {
  return <ColumnCtx.Provider value={column}>{children}</ColumnCtx.Provider>
}

/**
 * One section, kept mounted once it has been shown so its selection, filters and the scroll of its list are where the
 * person left them when they come back. Its center hides while another section is on screen.
 */
export function SectionMount({ active, children }: { section: Section; active: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(active)
  if (active && !shown) setShown(true)
  if (!shown) return null
  return (
    <ActiveCtx.Provider value={active}>
      {/* `contents` lets the section's center take the task area's own flex row as a thread pane does. */}
      <div className={active ? 'contents' : 'hidden'}>{children}</div>
    </ActiveCtx.Provider>
  )
}

/**
 * The list column every section shares: its name with actions beside it, an optional primary button and filters, and
 * the list in its own scroll area, so each section keeps its own scroll position.
 */
export function SectionList({
  label,
  title,
  actions,
  primary,
  toolbar,
  children,
  footer,
}: {
  label: string
  title?: ReactNode
  actions?: ReactNode
  primary?: ReactNode
  toolbar?: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  const column = useContext(ColumnCtx)
  const active = useContext(ActiveCtx)
  if (!column) return null
  return createPortal(
    <section
      aria-label={label}
      className={cn('section-list min-h-0 min-w-0 flex-1 flex-col', active ? 'flex' : 'hidden')}
      hidden={!active}
    >
      <div className="flex flex-none flex-col gap-1 px-2 pt-0.5 pb-1.5">
        {(title || actions) && (
          <div className="@container flex min-h-8 items-center gap-1 pl-2">
            {/* A control as the title (a picker) truncates its own text; clipping here would cut off its hover fill. */}
            <h2
              className={`m-0 min-w-0 flex-1 text-control font-medium text-foreground ${typeof (title ?? label) === 'string' ? 'truncate' : 'flex'}`}
            >
              {title ?? label}
            </h2>
            {actions && <div className="flex flex-none items-center gap-0.5">{actions}</div>}
          </div>
        )}
        {primary}
        {toolbar}
      </div>
      <OverlayScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-0.5 px-2 pt-0.5 pb-4">{children}</div>
      </OverlayScrollArea>
      {footer && <div className="flex-none px-2 pb-2">{footer}</div>}
    </section>,
    column,
  )
}

/** A group in a section's list: its name and a plain count, folding as the thread list's groups do. */
export function ListGroup({
  id,
  title,
  icon,
  count,
  children,
  actions,
  sticky = false,
  handle,
}: {
  id: string
  title: string
  icon?: ComponentProps<typeof SectionHead>['icon']
  count?: number
  children: ReactNode
  actions?: ReactNode
  /** The title stays at the top while the group's rows scroll under it (32px tall, for rows sticking beneath it). */
  sticky?: boolean
  /** Drag handlers for the title, when the whole group can be dragged to another place in its list. */
  handle?: HTMLAttributes<HTMLDivElement>
}) {
  const { open, setOpen } = useSharedSidebarSection(`section:list:${id}`)
  const head = (
    <SectionHead
      title={title}
      icon={icon}
      count={count}
      open={open}
      onToggle={() => setOpen(!open)}
      controls={`list-${id}`}
    >
      {actions}
    </SectionHead>
  )
  return (
    <div>
      {sticky || handle ? (
        <div {...handle} className={cn(sticky && 'sticky top-0 z-[2] bg-(--sidebar)', handle && 'touch-none')}>
          {head}
        </div>
      ) : (
        head
      )}
      <Collapse open={open} id={`list-${id}`} className="flex flex-col gap-0.5">
        {children}
      </Collapse>
    </div>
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
        selected && 'bg-(--row-selected) text-foreground hover:bg-(--row-selected)',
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
          {attention ? (
            <StatusGlyph status="needs-you" size={12} label={null} />
          ) : (
            unread && (
              <span className="size-1.5 flex-none rounded-full bg-muted-foreground">
                <span className="sr-only">{t('Unread')}</span>
              </span>
            )
          )}
        </span>
        {status && <span className="truncate text-caption text-muted-foreground">{status}</span>}
      </span>
    </RowButton>
  )
}
