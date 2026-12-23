import type { ComponentType, ReactNode, Ref } from 'react'
import { SERVICE_LINK_TARGET } from '@ramu/shared/browserLinks'
import { ExternalLink, X } from '@/icons'
import { Button } from './desktop-button'

/**
 * The top row of a page (Pull requests, Issues, Usage): its mark and title, then its tabs at the left, and its actions
 * at the right, across the page's whole width. Every control in it is 28px, the default button and icon sizes.
 */
export function PageHeader({
  icon: Icon,
  title,
  before,
  after,
  tabs,
  actions,
}: {
  /** The page's own mark, as in the sidebar. A page reached from another names that one in `before` instead. */
  icon?: ComponentType<{ size?: number; className?: string }>
  title: string
  before?: ReactNode
  /** What the whole page is about, such as the host it shows. */
  after?: ReactNode
  tabs?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex h-(--pane-bar-h,44px) flex-none border-b border-(--line)">
      {/* With the sidebar hidden, a margin keeps this drag area off the title bar's buttons: it comes later in the
          document, so padding would let it swallow their clicks. */}
      <div className="flex min-w-0 flex-1 items-center gap-3 px-6 in-[.no-sidebar]:ml-(--collapsed-lead) in-[.no-sidebar]:pl-0 [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_a]:[-webkit-app-region:no-drag] [&_[role=tab]]:[-webkit-app-region:no-drag]">
        <div className="flex min-w-0 items-center gap-2">
          {before}
          <h1 className="m-0 flex flex-none items-center gap-2 text-control font-semibold text-foreground">
            {Icon && <Icon size={16} className="flex-none text-muted-foreground" aria-hidden="true" />}
            {title}
          </h1>
          {after}
        </div>
        {tabs && <div className="flex h-full flex-none items-center">{tabs}</div>}
        <div className="ml-auto flex min-w-0 items-center justify-end gap-1">{actions}</div>
      </div>
    </div>
  )
}

/** The row under a page's header that narrows its list: the search first, then the filters. */
export function ListToolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-11 min-w-0 flex-none items-center gap-1.5 overflow-hidden border-b border-(--line) pr-3 pl-5">
      {children}
    </div>
  )
}

/** The search in a list's toolbar: it takes what room the filters leave, and always keeps some. */
export function ToolbarSearch({ children, ref }: { children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="min-w-20 flex-1">
      {children}
    </div>
  )
}

/** The look of a filter that narrows the list, against one that lets everything through. */
export const FILTER_CHOSEN = 'bg-(--selected) text-foreground hover:bg-(--selected)'

/** One filter in a list's toolbar, with a clear button once it narrows the list. It shortens before the search does. */
export function ToolbarFilter({
  chosen,
  clearLabel,
  onClear,
  children,
}: {
  chosen: boolean
  clearLabel: string
  onClear: () => void
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 shrink-[3] items-center">
      {children}
      {chosen && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="-ml-1 flex-none text-muted-foreground"
          aria-label={clearLabel}
          onClick={onClear}
        >
          <X size={12} />
        </Button>
      )}
    </div>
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
