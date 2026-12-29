import type { ComponentProps, ComponentType, ReactNode, Ref } from 'react'
import { cn } from 'cn'
import { SERVICE_LINK_TARGET } from '@ramu/shared/browserLinks'
import { ExternalLink, FilterX, X } from '@/icons'
import { RefreshIcon } from '@/components/refresh-icon'
import { formatLocale, t } from '../i18n'
import { CLEARS_FILTERS } from '../lib/clearFilters'
import { timeAgo } from '../Menu'
import { TOOLBAR_CONTROL_CLASS } from './button-classes'
import { Button } from './desktop-button'
import { WindowDragArea } from './window-drag-area'

/**
 * The top row of a page (Pull requests, Issues, Usage): its mark and title, then its tabs at the left, and its actions
 * at the right, across the page's whole width. Every control in it is 28px, the default button and icon sizes.
 */
export function PageHeader({
  icon: Icon,
  title,
  after,
  tabs,
  actions,
}: {
  /** The page's own mark, as in the sidebar. */
  icon?: ComponentType<{ size?: number; className?: string }>
  title: string
  /** What the whole page is about, such as the host it shows. */
  after?: ReactNode
  tabs?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex h-(--pane-bar-h,44px) flex-none border-b border-(--line)">
      {/* With the sidebar hidden, a margin keeps this drag area off the title bar's buttons: it comes later in the
          document, so padding would let it swallow their clicks. */}
      <div className="relative flex min-w-0 flex-1 items-center gap-3 px-5 in-[.no-sidebar]:ml-(--collapsed-lead) in-[.no-sidebar]:pl-0 [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_a]:[-webkit-app-region:no-drag] [&_[role=tab]]:[-webkit-app-region:no-drag]">
        <WindowDragArea />
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="m-0 flex flex-none items-center gap-2 text-control font-semibold text-foreground">
            {Icon && <Icon size={16} className="flex-none text-muted-foreground" aria-hidden="true" />}
            {title}
          </h1>
          {after}
        </div>
        {tabs && (
          // Tabs scroll in a page too narrow for them, so the actions stay in reach.
          <div className="flex h-full min-w-12 shrink-[1000] items-center overflow-x-auto [scrollbar-width:none]">
            {tabs}
          </div>
        )}
        <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5">{actions}</div>
      </div>
    </div>
  )
}

/**
 * An action in a page's header or toolbar, in the one quiet style of the filters beside it. `square` leaves only its
 * icon, and then it needs an `aria-label`.
 */
export function ToolbarButton({
  square = false,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size' | 'className'> & { square?: boolean; className?: string }) {
  return (
    <Button
      variant="ghost"
      className={cn(TOOLBAR_CONTROL_CLASS, square && 'w-7 justify-center px-0', className)}
      {...props}
    />
  )
}

/** Reads a list again. When it was last read, if known, is part of the same button. */
export function RefreshButton({
  label,
  title = label,
  updatedAt = 0,
  busy,
  disabled = busy,
  onClick,
}: {
  label: string
  title?: string
  updatedAt?: number
  busy: boolean
  disabled?: boolean
  onClick: () => void
}) {
  const updated = updatedAt > 0 ? t('Updated {0}', { '0': timeAgo(updatedAt) }) : ''
  return (
    <ToolbarButton
      square={!updated}
      className="min-w-7 shrink"
      aria-label={updated ? `${label} · ${updated}` : label}
      title={updated ? `${title} · ${new Date(updatedAt).toLocaleString(formatLocale())}` : title}
      disabled={disabled}
      onClick={onClick}
    >
      {updated && <span className="min-w-0 truncate">{updated}</span>}
      <RefreshIcon busy={busy} />
    </ToolbarButton>
  )
}

/**
 * A search with its filters and actions, on one line. When the line runs out of room the search shortens first, then the
 * longest filter: a grid shares the room out evenly, where a flex row would cut a short name along with a long one.
 */
export const TOOLBAR_ROW_CLASS =
  'grid min-w-0 auto-cols-[minmax(auto,max-content)] grid-flow-col grid-cols-[minmax(72px,1fr)] items-center gap-1.5'

/** The row under a page's header that narrows its list, around a `FilterLine`. Its edges are the header's. */
export function ListToolbar({ children }: { children: ReactNode }) {
  return <div className="flex h-11 min-w-0 flex-none items-center overflow-hidden px-5">{children}</div>
}

/** The search in a list's toolbar: it takes what room the filters leave, and always keeps some. */
export function ToolbarSearch({ children, ref }: { children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="@container/search min-w-0">
      {children}
    </div>
  )
}

/** The look of a toolbar control that changes the list, against one at its default. */
export const FILTER_CHOSEN = 'bg-(--selected) text-foreground hover:bg-(--selected)'

/**
 * One filter in a list's toolbar. It is as wide as its value up to a limit and shortens only when the row runs out of
 * room. Once it narrows the list, a clear button takes the place of its chevron, so its width stays the same.
 */
export function ToolbarFilter({
  chosen,
  clearLabel,
  onClear,
  children,
}: {
  chosen: boolean
  clearLabel: string
  onClear: () => void
  /** A `ChipMenu`, or a bare `Combobox` with `TOOLBAR_CONTROL_CLASS`. */
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'relative flex max-w-60 min-w-12 [&_.chip]:max-w-full [&_.chip]:min-w-0 [&_.chip]:flex-auto',
        chosen &&
          '[&_.chip]:bg-(--selected) [&_.chip]:pr-7 [&_.chip]:text-foreground [&_.chip:hover]:bg-fill-hover [&_.chip>svg:last-child]:hidden',
      )}
    >
      {children}
      {chosen && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute inset-y-0 right-1 my-auto size-5 min-h-5 rounded-(--radius-xs) text-muted-foreground"
          aria-label={clearLabel}
          {...CLEARS_FILTERS}
          onClick={(event) => {
            // The button goes away with the value; its filter keeps the keyboard's place.
            event.currentTarget.parentElement?.querySelector<HTMLElement>('.chip')?.focus()
            onClear()
          }}
        >
          <X size={12} />
        </Button>
      )}
    </div>
  )
}

/** Clears a list's search and filters in one press, once `count` of them narrow it: one alone has its own clear button. */
export function ClearFilters({ count, onClear }: { count: number; onClear: () => void }) {
  if (count < 2) return null
  return (
    <ToolbarButton
      square
      aria-label={t('Clear filters')}
      title={t('Clear filters')}
      {...CLEARS_FILTERS}
      onClick={onClear}
    >
      <FilterX size={14} aria-hidden="true" />
    </ToolbarButton>
  )
}

/** The column a chosen item reads in, at the same inset on every page; the page sets how wide it may grow. */
export const DETAIL_COLUMN_CLASS = '@container/detail flex w-full min-w-0 flex-col px-6 pt-4 pb-8'

/**
 * The top of a chosen item (a pull request, an issue, a routine): where it lives and what can be done with it in one
 * 28px row, then its title, then where it stands.
 */
export function DetailHeader({
  lead,
  actions,
  title,
  children,
}: {
  lead?: ReactNode
  actions?: ReactNode
  title: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="flex min-w-0 flex-col gap-2">
      {(lead || actions) && (
        <div className="flex h-7 min-w-0 items-center gap-1.5 text-control text-(--text-3)">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">{lead}</div>
          {actions && <div className="flex min-w-0 items-center justify-end gap-1.5">{actions}</div>}
        </div>
      )}
      <h2 className="m-0 text-heading leading-snug font-semibold tracking-[-0.01em] text-foreground [overflow-wrap:anywhere]">
        {title}
      </h2>
      {children && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1.5 text-caption text-(--text-3)">
          {children}
        </div>
      )}
    </header>
  )
}

/**
 * A fact in a `DetailHeader`'s last line. `more`: another follows it, after a dot that stays at this one's end when the
 * line wraps, so no line starts with one.
 */
export function HeaderFact({ more = false, children }: { more?: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      {children}
      {more && (
        <span className="flex-none" aria-hidden="true">
          ·
        </span>
      )}
    </span>
  )
}

/** Opens an item on the service it comes from. The one place its arrow-out mark stands alone: it means leaving Ramu. */
export function ServiceLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target={SERVICE_LINK_TARGET}
      rel="noreferrer"
      title={label}
      aria-label={label}
      className="inline-flex size-7 flex-none items-center justify-center rounded-(--radius-control) text-muted-foreground no-underline hover:bg-fill-hover hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <ExternalLink size={16} aria-hidden="true" />
    </a>
  )
}
