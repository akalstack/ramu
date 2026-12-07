import { createContext, useContext, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from '@/icons'
import { brandOf } from '@ramu/shared/brands'
import { cn } from 'cn'
import { BrandIcon } from '@/components/brand-icon'
import { RowButton } from '@/components/row-button'
import { Dialog } from '../Menu'
import { SearchInput } from '../SearchInput'
import { useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'

/**
 * The square tile beside every plugin, skill and server: the brand's mark when Ramu has one, else the author's picture
 * (fetched through the host, as comment pictures are), else its first letter, so a list scans by shape and never
 * shows a gap.
 */
export function ExtensionIcon({
  name,
  icon,
  picture,
  size = 36,
}: {
  name: string
  icon?: ReactNode
  picture?: string | null
  size?: number
}) {
  const brand = icon ? null : brandOf(name)
  const { id: hostId, invoke } = useHost()
  const image = useQuery({
    queryKey: ['forge-avatar', hostId, picture],
    queryFn: () => invoke('forge.avatar', picture!),
    enabled: !icon && !brand && !!picture,
    staleTime: Infinity,
    retry: false,
  }).data
  if (!icon && !brand && image)
    return (
      <img
        src={image}
        alt=""
        aria-hidden="true"
        className="flex-none rounded-(--radius-s) object-cover [box-shadow:inset_0_0_0_1px_var(--line)]"
        style={{ width: size, height: size }}
      />
    )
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

/** A name as people read it: a plugin's lowercase id gets a capital first letter. */
const ACRONYMS = new Set(['cli', 'mcp', 'lsp', 'api', 'sdk', 'ai', 'aws', 'gcp', 'sql', 'ui', 'pr', 'md'])
/** A plugin, skill or server's name as words: "fly-cli" reads "Fly CLI". */
export const displayName = (name: string) =>
  name
    .split('-')
    .filter(Boolean)
    .map((word, index) =>
      ACRONYMS.has(word) ? word.toUpperCase() : index ? word : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ')

/** A list of items, one 36px row each. */
export function ExtensionGrid({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col p-0">
      {children}
    </ul>
  )
}

/**
 * One plugin, skill or server as one 36px row (DIRECTION.md "One row everywhere"): its tile, name and a quiet line
 * about it, opening its details; the trailing action (Install, Turn on, a state) sits apart from the row so it can be
 * pressed without opening it.
 */
export function ExtensionItem({
  name,
  title,
  subtitle,
  icon,
  picture,
  badge,
  action,
  muted,
  selected,
  onOpen,
}: {
  name: string
  title?: string
  subtitle: ReactNode
  icon?: ReactNode
  /** The author's picture, used when Ramu has no mark for the name. */
  picture?: string | null
  badge?: ReactNode
  action?: ReactNode
  muted?: boolean
  /** Its details are open beside the list. */
  selected?: boolean
  onOpen?: () => void
}) {
  const body = (
    <>
      <span className={cn('flex flex-none', muted && 'opacity-55')}>
        <ExtensionIcon name={name} icon={icon} picture={picture} size={24} />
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
      {action && <div className="flex flex-none items-center gap-1.5 pr-2">{action}</div>}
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

/**
 * The tabs of Connectors and skills, drawn at the start of each tab's header line so the tabs, the search and the Add
 * actions share one row.
 */
export const ToolTabsContext = createContext<ReactNode>(null)

/** The page's tabs, search and Add actions on one line, then what it is for. */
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
  const tabs = useContext(ToolTabsContext)
  return (
    <header className="flex flex-col gap-1 pb-1.5">
      {/* The settings section or tab already names it on screen. */}
      <h2 className="sr-only">{title}</h2>
      <div className="flex min-h-9 items-center gap-2">
        {tabs}
        <span className="min-w-0 flex-1" />
        <SearchInput
          className="h-7! w-[220px] min-w-[120px] shrink border-transparent! bg-transparent! shadow-[inset_0_0_0_1px_var(--line)]!"
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          maxLength={200}
          onChange={(event) => onQuery(event.target.value)}
          onClear={() => onQuery('')}
        />
        <div className="flex flex-none items-center gap-1.5">{actions}</div>
      </div>
      <p className="m-0 text-caption text-(--text-3)">{description}</p>
    </header>
  )
}

/**
 * The full manager for a part of Connectors or Skills, folded away: identity accounts, sign-in by address, copies' source
 * changes and the rest that most people never need.
 */
export function Advanced({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group mt-2 border-t border-line">
      <summary className="flex h-8 cursor-pointer list-none items-center gap-1.5 text-caption text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight
          size={13}
          aria-hidden="true"
          className="flex-none text-(--text-3) group-open:rotate-90 motion-safe:transition-transform"
        />
        {title}
      </summary>
      <div className="mt-1 flex flex-col gap-2">{children}</div>
    </details>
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
 * What a catalog entry (a plugin, service or skill not yet added) is, opened from its row: looking changes nothing,
 * and only its one action (Install, Sign in) starts adding it.
 */
export function CatalogDetail({
  name,
  title,
  description,
  icon,
  picture,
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
  picture?: string | null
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
        <ExtensionIcon name={name} icon={icon} picture={picture} size={44} />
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
