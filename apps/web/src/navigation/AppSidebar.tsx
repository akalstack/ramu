import type { ComponentType, ReactNode } from 'react'
import { MARK, MARK_VIEW_BOX } from '@ramu/shared/brandMark'
import { RAIL_SECTIONS, SECTIONS, type Section } from '@ramu/shared/sections'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import {
  Blocks,
  CalendarClock,
  CircleDot,
  FileText,
  GitPullRequest,
  Inbox,
  MessagesSquare,
  Search,
  SquarePen,
} from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'

/** Customize sits at the rail's foot, above Usage and the hosts, since it sets up the work rather than holding it. */
const FOOT_PLACES = ['customize'] as const
type Place = (typeof RAIL_SECTIONS)[number] | (typeof FOOT_PLACES)[number]

/** Ramu's mark: the stem in the text colour, the dot in Ramu's violet. */
function RamuMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEW_BOX} fill="none" aria-hidden="true">
      <path d={MARK.stem} stroke="currentColor" strokeWidth="120" strokeLinecap="round" />
      <circle {...MARK.dot} fill={MARK.dotColor} />
    </svg>
  )
}

/** The places the rail shows; a section without an entry here is not one of them. */
const PLACES: Partial<Record<Place, { label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }> }>> =
  {
    threads: { label: 'Threads', Icon: MessagesSquare },
    'needs-you': { label: 'Needs you', Icon: Inbox },
    pulls: { label: 'Pull requests', Icon: GitPullRequest },
    issues: { label: 'Issues', Icon: CircleDot },
    routines: { label: 'Routines', Icon: CalendarClock },
    artifacts: { label: 'Artifacts', Icon: FileText },
    customize: { label: 'Customize', Icon: Blocks },
  }

/** What the places say beside their names: threads at work, what waits on the person, pull requests waiting. */
export interface PlaceCounts {
  running: number
  needsYou: number
  pullRequests: number
}

/**
 * The sidebar: a rail of icons down the window's left edge (Ramu's places and the hosts footer), and beside it Ramu's
 * mark with Search and New thread over the person's threads, one list across every host. Nothing in it changes with the
 * place on screen; each place's own lists and filters are in its page. Folded, only the rail stays, and it takes the
 * mark, Search and New thread at its top.
 */
export function AppSidebar({
  collapsed,
  current,
  counts,
  onPlace,
  onNewThread,
  onSearch,
  threads,
  footer,
}: {
  collapsed: boolean
  /** The place marked as the one on screen; null while another page is. */
  current: Section | null
  counts: PlaceCounts
  onPlace: (place: Place) => void
  /** Opens New thread, as ⌘N does. */
  onNewThread: () => void
  /** Opens the search across every host, as ⌘K does. */
  onSearch: () => void
  /** Every host's threads. */
  threads: ReactNode
  footer: ReactNode
}) {
  useLanguage()
  return (
    <nav className="app-sidebar flex h-full min-h-0 min-w-0" aria-label={t('Sidebar')}>
      <div className="flex w-[52px] flex-none flex-col items-center gap-1 pt-0.5 pb-2">
        {collapsed && <RailTop onNewThread={onNewThread} onSearch={onSearch} />}
        <PlaceIcons places={RAIL_SECTIONS} label={t('Places')} current={current} counts={counts} onPlace={onPlace} />
        <span className="flex-1" />
        <PlaceIcons places={FOOT_PLACES} label={t('Setup')} current={current} counts={counts} onPlace={onPlace} />
        {footer}
      </div>
      {!collapsed && (
        <OverlayScrollArea className="min-h-0 min-w-0 flex-1">
          <div className="flex flex-col gap-0.5 pt-0.5 pr-2.5 pb-4">
            <ListTop onNewThread={onNewThread} onSearch={onSearch} />
            {threads}
          </div>
        </OverlayScrollArea>
      )}
    </nav>
  )
}

/** The thread list's top: Ramu's mark and name, then Search and New thread, with their shortcuts in their tooltips. */
function ListTop({ onNewThread, onSearch }: { onNewThread: () => void; onSearch: () => void }) {
  useLanguage()
  const search = `${t('Search')} (${formatKeys('mod+k')})`
  const create = `${t('New thread')} (${formatKeys('mod+n')})`
  return (
    <div className="flex h-9 flex-none items-center gap-1 pb-1">
      <span className="flex min-w-0 flex-1 items-center gap-2 px-1.5" role="img" aria-label="Ramu">
        <RamuMark size={16} />
        <span className="truncate text-control font-semibold text-foreground" aria-hidden="true">
          Ramu
        </span>
      </span>
      <ListTopButton label={search} onClick={onSearch}>
        <Search size={15} strokeWidth={1.6} />
      </ListTopButton>
      <ListTopButton label={create} onClick={onNewThread} className="sidebar-new-thread">
        <SquarePen size={15} strokeWidth={1.6} />
      </ListTopButton>
    </div>
  )
}

function ListTopButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        'size-[30px] flex-none justify-center rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground',
        className,
      )}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/**
 * The folded rail's top: Ramu's mark, then New thread and Search, the two ways to start from anywhere, with their shortcuts in
 * their tooltips.
 */
function RailTop({ onNewThread, onSearch }: { onNewThread: () => void; onSearch: () => void }) {
  useLanguage()
  return (
    <div className="flex flex-col items-center gap-1 pb-1">
      <span className="grid size-9 place-items-center" role="img" aria-label="Ramu">
        <RamuMark size={18} />
      </span>
      <RailButton label={`${t('New thread')} (${formatKeys('mod+n')})`} onClick={onNewThread}>
        <SquarePen size={16} strokeWidth={1.6} />
      </RailButton>
      <RailButton label={`${t('Search')} (${formatKeys('mod+k')})`} onClick={onSearch}>
        <Search size={16} strokeWidth={1.6} />
      </RailButton>
    </div>
  )
}

/**
 * Ramu's places as a rail of icons (⌘ and their number), the one on screen filled. What waits on the person shows as an amber count
 * on Needs you; threads at work and pull requests waiting as a quiet dot.
 */
function PlaceIcons({
  places,
  label,
  current,
  counts,
  onPlace,
}: {
  places: readonly Place[]
  label: string
  current: Section | null
  counts: PlaceCounts
  onPlace: (place: Place) => void
}) {
  useLanguage()
  return (
    <div role="list" aria-label={label} className="flex flex-col items-center gap-1">
      {places.map((place) => {
        const shown = PLACES[place]
        if (!shown) return null
        const { label, Icon } = shown
        // ⌘1–9 follow the sections' own order, so a key stays with its place.
        const digit = SECTIONS.indexOf(place) + 1
        const waiting = place === 'needs-you' ? counts.needsYou : 0
        const quiet =
          place === 'threads'
            ? counts.running > 0 && t('{0} running', { 0: counts.running })
            : place === 'pulls' && counts.pullRequests > 0 && t('{0} pull requests', { 0: counts.pullRequests })
        return (
          <div role="listitem" key={place}>
            <RailButton
              label={`${t(label)} (${formatKeys(`mod+${digit}`)})`}
              pressed={current === place}
              description={waiting ? t('{0} need you', { 0: waiting }) : quiet || undefined}
              place={place}
              onClick={() => onPlace(place)}
            >
              <Icon size={16} strokeWidth={1.6} />
              {/* A count up to 9; above that a plain dot, since a wider badge would cover the icon. */}
              {waiting > 9 ? (
                <span
                  className="activity-badge pointer-events-none absolute top-1 right-1 size-2 rounded-full [background:var(--primary)] [box-shadow:0_0_0_2px_var(--window)]"
                  aria-hidden="true"
                />
              ) : waiting > 0 ? (
                <span
                  className="activity-badge pointer-events-none absolute top-0.5 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full px-1 text-[length:9px] leading-[1] font-semibold tabular-nums [background:var(--primary)] [color:var(--primary-ink)] [box-shadow:0_0_0_2px_var(--window)]"
                  aria-hidden="true"
                >
                  {waiting}
                </span>
              ) : quiet ? (
                <span
                  className={cn(
                    'pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full [box-shadow:0_0_0_2px_var(--window)]',
                    place === 'threads' ? '[background:var(--run)]' : 'bg-muted-foreground',
                  )}
                  aria-hidden="true"
                />
              ) : null}
            </RailButton>
          </div>
        )
      })}
    </div>
  )
}

/** One icon of the folded sidebar, the place's own icon, with the one on screen filled. */
function RailButton({
  label,
  pressed,
  description,
  place,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  description?: string
  place?: Place
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        place && 'sidebar-place',
        'relative size-9 flex-none justify-center overflow-visible rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground',
        pressed && 'bg-(--selected) text-foreground hover:bg-(--selected)',
      )}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-description={description}
      data-place={place}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
