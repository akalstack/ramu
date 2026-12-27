import { SearchField } from '@/components/search-field'
import { useEffect, useRef, type ReactNode } from 'react'
import { brandOf } from '@ramu/shared/brands'
import { displayName } from '@ramu/shared/browseCatalog'
import { cn } from 'cn'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { Ellipsis } from '@/icons'
import { Dialog, useContextMenu, type MenuEntry } from '../Menu'
import { t, useLanguage } from '../i18n'

/**
 * The square tile beside every connector, skill and server: the brand's mark when Ramu has one, else its first letter,
 * so a list scans by shape and never shows a gap.
 */
export function ExtensionIcon({ name, icon, size = 36 }: { name: string; icon?: ReactNode; size?: number }) {
  const brand = icon ? null : brandOf(name)
  return (
    <span
      className="flex flex-none items-center justify-center rounded-(--radius-s) bg-fill text-muted-foreground [box-shadow:inset_0_0_0_1px_var(--line)]"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {icon ??
        (brand ? (
          <BrandIcon brand={brand} size={Math.round(size * 0.5)} />
        ) : (
          <span className="font-medium uppercase" style={{ fontSize: Math.round(size * 0.4) }}>
            {name.replace(/[^a-z0-9]/gi, '').slice(0, 1) || '?'}
          </span>
        ))}
    </span>
  )
}

/** A list of items, one 36px row each. */
export function ExtensionGrid({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col p-0">
      {children}
    </ul>
  )
}

/** How long the pointer or focus rests on a row before what it opens is read, so passing over a list reads nothing. */
const REST_MS = 120

/** Handlers that call `run` once the pointer or focus has rested on an element. */
function useRest(run: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!run) return {}
  const start = () => {
    stop()
    timer.current = setTimeout(run, REST_MS)
  }
  return { onPointerEnter: start, onPointerLeave: stop, onFocus: start, onBlur: stop }
}

/** A row's menu: a button at its end that shows with the pointer or focus on the row, and a right-click on the row. */
function useRowMenu(menu: { label: string; items: MenuEntry[] } | undefined) {
  const context = useContextMenu(menu?.label ?? '', menu?.items ?? [])
  if (!menu) return { handlers: {}, button: null }
  return {
    handlers: { onContextMenu: context.onContextMenu, onKeyDown: context.onKeyDown },
    button: (
      <>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn(
            'opacity-0 group-focus-within/item:opacity-100 group-hover/item:opacity-100 [@media(hover:none)]:opacity-100',
            context.menu && 'opacity-100',
          )}
          aria-haspopup="menu"
          aria-expanded={!!context.menu}
          aria-label={menu.label}
          title={t('More actions')}
          onClick={(event) => context.openBelow(event.currentTarget)}
        >
          <Ellipsis size={14} aria-hidden />
        </Button>
        {context.menu}
      </>
    ),
  }
}

/**
 * One connector, skill or server as one 36px row (docs/contributing/ui.md "One row everywhere"): its tile, name and a quiet line
 * about it, opening its details; the trailing action (Install, Turn on, a state) sits apart from the row so it can be
 * pressed without opening it.
 */
export function ExtensionItem({
  name,
  title,
  subtitle,
  icon,
  badge,
  action,
  muted,
  selected,
  onOpen,
  onAhead,
  menu,
  endRoom,
}: {
  name: string
  title?: string
  subtitle: ReactNode
  icon?: ReactNode
  badge?: ReactNode
  action?: ReactNode
  muted?: boolean
  /** Its details are open beside the list. */
  selected?: boolean
  onOpen?: () => void
  /** Reads what opening it needs, once the pointer or focus rests on the row. */
  onAhead?: () => void
  /** What else can be done with it, such as Remove. */
  menu?: { label: string; items: MenuEntry[] }
  /** Keeps the same room at the end whatever is there, so badges line up between rows with and without an action. */
  endRoom?: boolean
}) {
  const rest = useRest(onAhead)
  const more = useRowMenu(menu)
  const body = (
    <>
      <span className={cn('flex flex-none', muted && 'opacity-55')}>
        <ExtensionIcon name={name} icon={icon} size={24} />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden whitespace-nowrap">
        <span
          className={cn(
            'flex-none truncate text-control font-medium [max-width:60%]',
            muted ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {title ?? displayName(name)}
        </span>
        <span className="min-w-0 flex-1 truncate text-control text-(--text-3)">{subtitle}</span>
      </span>
      {badge && <span className="flex flex-none items-center">{badge}</span>}
    </>
  )
  return (
    <li
      {...rest}
      {...more.handlers}
      className={cn(
        'group/item relative -mx-2 flex h-9 min-w-0 items-center gap-2 rounded-(--radius-row) hover:bg-hover',
        selected && 'bg-(--selected) hover:bg-(--selected)',
      )}
    >
      {onOpen ? (
        <RowButton
          className="h-9 min-h-9 min-w-0 flex-1 gap-2.5 rounded-(--radius-row) px-2 py-0 hover:bg-transparent"
          aria-current={selected || undefined}
          onClick={onOpen}
        >
          {body}
        </RowButton>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2">{body}</div>
      )}
      {(action || more.button || endRoom) && (
        <div className={cn('flex flex-none items-center gap-1.5 pr-2', endRoom && 'min-w-28 justify-end')}>
          {action}
          {more.button}
        </div>
      )}
    </li>
  )
}

export function SectionTitle({
  title,
  count,
  help,
  action,
}: {
  title: string
  count?: number
  help?: string
  /** A compact control for the section, such as a filter, kept at the title's end. */
  action?: ReactNode
}) {
  return (
    <div className="mt-3 flex min-h-[26px] items-center justify-between gap-3">
      <h3 className="m-0 flex min-w-0 items-center gap-1.5 text-caption font-medium text-(--text-3)">
        <span className="flex-none">{title}</span>
        {count !== undefined && <span className="flex-none tabular-nums">{count}</span>}
        {help && (
          <span className="ml-1 min-w-0 truncate font-normal" title={help}>
            {help}
          </span>
        )}
      </h3>
      {action && <div className="flex-none">{action}</div>}
    </div>
  )
}

/** A Customize section's title and what it is for, then its search with the Add actions beside it. */
export function ToolSettingsHeader({
  title,
  description,
  query,
  onQuery,
  placeholder,
  actions,
}: {
  title: string
  description: string
  query: string
  onQuery: (value: string) => void
  placeholder: string
  actions?: ReactNode
}) {
  useLanguage()
  return (
    <header className="flex flex-col gap-4 pb-2">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-heading font-semibold text-foreground">{title}</h1>
        <p className="m-0 text-control text-muted-foreground">{description}</p>
      </div>
      <div className="flex min-h-7 items-center gap-1.5">
        <SearchField
          className="min-w-[120px] flex-1"
          size="sm"
          label={placeholder}
          value={query}
          maxLength={200}
          onChange={onQuery}
        />
        {actions && <div className="flex min-w-0 items-center gap-1.5">{actions}</div>}
      </div>
    </header>
  )
}

/** A quiet line for an empty or loading list. */
export function Quiet({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return (
    <p
      role={alert ? 'alert' : 'status'}
      className={cn('m-0 px-2 py-3 text-caption', alert ? 'text-bad' : 'text-muted-foreground')}
    >
      {children}
    </p>
  )
}

/**
 * What a catalog entry (a service or skill not yet added) is, opened from its row: looking changes nothing, and only
 * its one action (Install, Sign in) starts adding it.
 */
export function CatalogDetail({
  name,
  title,
  description,
  icon,
  badges,
  facts,
  actionLabel,
  onAction,
  onClose,
}: {
  name: string
  title?: string
  description?: ReactNode
  icon?: ReactNode
  badges?: ReactNode
  /** Short labelled lines, such as where it comes from and what it adds. */
  facts: { label: string; value: ReactNode }[]
  actionLabel: string
  onAction: () => void
  onClose: () => void
}) {
  useLanguage()
  return (
    <Dialog title={title ?? displayName(name)} confirmLabel={actionLabel} onConfirm={onAction} onCancel={onClose}>
      <div className="flex min-w-0 items-start gap-3">
        <ExtensionIcon name={name} icon={icon} size={44} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
          {description && <p className="m-0 text-control text-foreground">{description}</p>}
        </div>
      </div>
      {facts.length > 0 && (
        <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-caption">
          {facts.map((fact) => (
            <div key={fact.label} className="contents">
              <dt className="text-muted-foreground">{fact.label}</dt>
              <dd className="m-0 min-w-0 break-words text-foreground">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Dialog>
  )
}
