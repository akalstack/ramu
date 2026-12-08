import type { ComponentType, ReactNode } from 'react'
import { MARK, MARK_VIEW_BOX } from '@ramu/shared/brandMark'
import { RAIL_SECTIONS, type Section } from '@ramu/shared/sections'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { CalendarClock, CircleDot, FileText, GitPullRequest, Inbox, Briefcase, Search, SquarePen } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'

type Place = (typeof RAIL_SECTIONS)[number]

/** Ramu's mark as a place icon: the stem in the text colour, the dot in Ramu's violet. */
export function RamuMark({ size }: { size: number }) {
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
 * The sidebar: a rail of icons down the window's left edge (search, New thread, Ramu's places and the hosts footer),
 * and beside it the person's chats: each host with its topics under it, then the threads Ramu looks after. Nothing in
 * it changes with the place on screen; each place's own lists and filters are in its page. Folded, only the rail stays.
 */
export function AppSidebar({
  collapsed,
  current,
  counts,
  onPlace,
  onSearch,
  onNewThread,
  chats,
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
  footer: ReactNode
}) {
  useLanguage()
  const searchTitle = `${t('Search everything')} (${formatKeys('mod+k')})`
  const newTitle = `${t('New thread')} (${formatKeys('mod+n')})`
  return (
    <nav className="app-sidebar flex h-full min-h-0 min-w-0" aria-label={t('Sidebar')}>
      <div className="flex w-[52px] flex-none flex-col items-center gap-1 pt-0.5 pb-2">
        <RailButton label={searchTitle} onClick={onSearch}>
          <Search size={16} strokeWidth={1.6} />
        </RailButton>
        <RailButton label={newTitle} onClick={onNewThread}>
          <SquarePen size={16} strokeWidth={1.6} />
        </RailButton>
        <span className="my-1 h-px w-6 flex-none bg-(--line)" aria-hidden="true" />
        <PlaceIcons current={current} counts={counts} onPlace={onPlace} />
        <span className="flex-1" />
        {footer}
      </div>
      {!collapsed && (
        <OverlayScrollArea className="min-h-0 min-w-0 flex-1">
          <div className="flex flex-col gap-0.5 pt-0.5 pr-2.5 pb-4">{chats}</div>
        </OverlayScrollArea>
      )}
    </nav>
  )
}

/**
 * Ramu's places as a rail of icons (⌘1–7), the one on screen filled. What waits on the person shows as an amber count
 * on Needs you; threads at work and pull requests waiting as a quiet dot.
 */
function PlaceIcons({
  current,
  counts,
  onPlace,
}: {
  current: Section | null
  counts: PlaceCounts
  onPlace: (place: Place) => void
}) {
  useLanguage()
  return (
    <div role="list" aria-label={t('Places')} className="flex flex-col items-center gap-1">
      {RAIL_SECTIONS.map((place, index) => {
        const { label, Icon } = PLACES[place]
        const waiting = place === 'needs-you' ? counts.needsYou : 0
        const quiet =
          place === 'threads'
            ? counts.running > 0 && t('{0} running', { 0: counts.running })
            : place === 'pulls' && counts.pullRequests > 0 && t('{0} pull requests', { 0: counts.pullRequests })
        return (
          <div role="listitem" key={place}>
            <RailButton
              label={`${t(label)} (${formatKeys(`mod+${index + 1}`)})`}
              pressed={current === place}
              description={waiting ? t('{0} need you', { 0: waiting }) : quiet || undefined}
              place={place}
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
