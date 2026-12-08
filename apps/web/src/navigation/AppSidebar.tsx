import type { ComponentType, ReactNode } from 'react'
import { MARK, MARK_VIEW_BOX } from '@ramu/shared/brandMark'
import { badgeText } from '@ramu/shared/countBadges'
import { RAIL_SECTIONS, type Section } from '@ramu/shared/sections'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { Kbd } from '@/components/ui/kbd'
import { CalendarClock, CircleDot, FileText, GitPullRequest, Inbox, Briefcase, Search, SquarePen } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'

type Place = (typeof RAIL_SECTIONS)[number]

/** Ramu's mark as a place icon: the stem in the text colour, the dot in Ramu's violet. */
function RamuMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEW_BOX} fill="none" aria-hidden="true">
      <path d={MARK.stem} stroke="currentColor" strokeWidth="120" strokeLinecap="round" />
      <circle {...MARK.dot} fill={MARK.dotColor} />
    </svg>
  )
}

const PLACES: Record<Place, { label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }> }> = {
  ramu: { label: 'Ramu', Icon: ({ size }) => <RamuMark size={size ?? 16} /> },
  threads: { label: 'Work', Icon: Briefcase },
  'needs-you': { label: 'Needs you', Icon: Inbox },
  pulls: { label: 'Pull requests', Icon: GitPullRequest },
  issues: { label: 'Issues', Icon: CircleDot },
  routines: { label: 'Routines', Icon: CalendarClock },
  artifacts: { label: 'Artifacts', Icon: FileText },
}

/** What the places say beside their names: threads at work, what waits on the person, pull requests waiting. */
export interface PlaceCounts {
  running: number
  needsYou: number
  pullRequests: number
}

/**
 * The one sidebar (DIRECTION.md "Navigation"): search and New thread on top, then Ramu's places, then the person's
 * topics and the threads Ramu looks after, with the hosts footer at the foot. Nothing in it changes with the place on
 * screen; each place's own lists and filters are in its page. Folded, it is a 52px rail of the same icons.
 */
export function AppSidebar({
  collapsed,
  current,
  counts,
  onPlace,
  onSearch,
  onNewThread,
  chats,
  ramuHost,
  footer,
}: {
  collapsed: boolean
  /** The place marked as the one on screen; null while a topic or another page is. */
  current: Section | null
  counts: PlaceCounts
  onPlace: (place: Place) => void
  onSearch: () => void
  onNewThread: () => void
  /** Topics and the threads Ramu looks after. */
  chats: ReactNode
  /** The host whose Ramu is on screen, chosen at the end of the Ramu row; nothing with one host. */
  ramuHost?: ReactNode
  footer: ReactNode
}) {
  useLanguage()
  const meta = (place: Place): ReactNode => {
    if (place === 'threads' && counts.running > 0) return t('{0} running', { 0: counts.running })
    if (place === 'needs-you' && counts.needsYou > 0)
      return (
        // A plain number like the counts beside it, in amber, so the column of counts reads as one.
        <span className="font-medium text-need">{badgeText(counts.needsYou)}</span>
      )
    if (place === 'pulls' && counts.pullRequests > 0) return badgeText(counts.pullRequests)
    return undefined
  }
  const searchLabel = t('Search')
  const searchTitle = `${t('Search everything')} (${formatKeys('mod+k')})`
  const newTitle = `${t('New thread')} (${formatKeys('mod+n')})`

  if (collapsed)
    return (
      <nav
        className="app-sidebar flex h-full w-[52px] flex-col items-center gap-1 pt-0.5 pb-2"
        aria-label={t('Sidebar')}
      >
        <RailButton label={searchTitle} onClick={onSearch}>
          <Search size={16} strokeWidth={1.6} />
        </RailButton>
        <RailButton label={newTitle} onClick={onNewThread}>
          <SquarePen size={16} strokeWidth={1.6} />
        </RailButton>
        <span className="my-1 h-px w-6 flex-none bg-(--line)" aria-hidden="true" />
        {RAIL_SECTIONS.map((place, index) => {
          const { label, Icon } = PLACES[place]
          const waiting = place === 'needs-you' ? counts.needsYou : 0
          return (
            <RailButton
              key={place}
              label={`${t(label)} (${formatKeys(`mod+${index + 1}`)})`}
              pressed={current === place}
              description={waiting ? t('{0} need you', { 0: waiting }) : undefined}
              onClick={() => onPlace(place)}
            >
              <Icon size={16} strokeWidth={1.6} />
              {/* A count up to 9; above that a plain dot, since a wider badge would cover the icon. */}
              {waiting > 9 ? (
                <span
                  className="activity-badge pointer-events-none absolute top-1 right-1 size-2 rounded-full [background:var(--need)] [box-shadow:0_0_0_2px_var(--window)]"
                  aria-hidden="true"
                />
              ) : waiting > 0 ? (
                <span
                  className="activity-badge pointer-events-none absolute top-0.5 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full px-1 text-[length:9px] leading-[1] font-semibold tabular-nums [background:var(--need)] [color:var(--window)] [box-shadow:0_0_0_2px_var(--window)]"
                  aria-hidden="true"
                >
                  {waiting}
                </span>
              ) : null}
            </RailButton>
          )
        })}
        <span className="flex-1" />
        {footer}
      </nav>
    )

  return (
    <nav className="app-sidebar flex h-full min-h-0 min-w-0 flex-col" aria-label={t('Sidebar')}>
      <div className="@container flex flex-none items-center gap-1.5 px-2.5 pt-0.5 pb-2">
        <Button
          variant="ghost"
          className="sidebar-search h-[30px] min-w-0 flex-1 justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-(--text-3) shadow-[inset_0_0_0_1px_var(--line)] hover:bg-(--row-hover) hover:text-foreground"
          title={searchTitle}
          aria-label={searchTitle}
          onClick={onSearch}
        >
          <Search size={14} strokeWidth={1.6} className="flex-none" />
          <span className="min-w-0 flex-1 truncate text-left">{searchLabel}</span>
          <Kbd className="hidden @min-[200px]:inline-flex">{formatKeys('mod+k')}</Kbd>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="sidebar-new-thread size-[30px] flex-none justify-center rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)] hover:bg-(--row-hover) hover:text-foreground"
          aria-label={newTitle}
          title={newTitle}
          onClick={onNewThread}
        >
          <SquarePen size={15} strokeWidth={1.6} />
        </Button>
      </div>
      <OverlayScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-0.5 px-2.5 pb-4">
          <div role="list" aria-label={t('Places')} className="flex flex-col gap-0.5">
            {RAIL_SECTIONS.map((place, index) => {
              const { label, Icon } = PLACES[place]
              return (
                <div role="listitem" key={place} className="relative">
                  <Row
                    height="nav"
                    data-place={place}
                    lead={<Icon size={16} strokeWidth={1.6} />}
                    title={t(label)}
                    meta={meta(place)}
                    selected={current === place}
                    tooltip={`${t(label)} (${formatKeys(`mod+${index + 1}`)})`}
                    className={cn('sidebar-place hover:bg-(--row-hover)', current === place && 'hover:bg-(--selected)')}
                    onClick={() => onPlace(place)}
                  />
                  {/* Beside the row, not inside it, so the switcher is its own button rather than one nested in it. */}
                  {place === 'ramu' && ramuHost && (
                    <div className="absolute inset-y-0 right-1 flex items-center">{ramuHost}</div>
                  )}
                </div>
              )
            })}
          </div>
          {chats}
        </div>
      </OverlayScrollArea>
      <div className="flex-none px-2.5 pb-2">{footer}</div>
    </nav>
  )
}

/** One icon of the folded sidebar, the place's own icon, with the one on screen filled. */
function RailButton({
  label,
  pressed,
  description,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  description?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        'relative size-9 flex-none justify-center overflow-visible rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground',
        pressed && 'bg-(--selected) text-foreground hover:bg-(--selected)',
      )}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-description={description}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
