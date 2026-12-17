import type { ComponentType, ReactNode } from 'react'
import { RAIL_SECTIONS, SECTIONS, type Section } from '@ramu/shared/sections'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import {
  Blocks,
  CalendarClock,
  Ellipsis,
  CircleDot,
  FileText,
  GitPullRequest,
  Inbox,
  MessagesSquare,
  Search,
  SquarePen,
} from '@/icons'
import { RamuLogo, RamuMark } from '../Brand'
import { formatKeys, NEW_CHAT_KEYS } from '../commands'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'

/** Customize sits at the rail's foot, above Usage and the hosts, since it sets up the work rather than holding it. */
const FOOT_PLACES = ['customize'] as const
type Place = (typeof RAIL_SECTIONS)[number] | (typeof FOOT_PLACES)[number]

/** The places the rail shows; a section without an entry here is not one of them. */
const PLACES: Partial<Record<Place, { label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }> }>> =
  {
    // Its sidebar holds the chats and the threads, so the place is named for both.
    threads: { label: 'Work', Icon: MessagesSquare },
    'needs-you': { label: 'Needs you', Icon: Inbox },
    pulls: { label: 'Pull requests', Icon: GitPullRequest },
    issues: { label: 'Issues', Icon: CircleDot },
    routines: { label: 'Routines', Icon: CalendarClock },
    artifacts: { label: 'Artifacts', Icon: FileText },
    customize: { label: 'Customize', Icon: Blocks },
  }

/** The places the rail keeps in view; the rest wait behind its More button, still one keystroke (⌘ and their number) away. */
const PRIMARY_PLACES: readonly Place[] = ['threads', 'needs-you', 'pulls']
const MORE_PLACES: readonly Place[] = RAIL_SECTIONS.filter((place) => !PRIMARY_PLACES.includes(place))

/** What the places say beside their names: threads at work, what waits on the person, pull requests waiting. */
export interface PlaceCounts {
  running: number
  needsYou: number
  pullRequests: number
}

/**
 * The sidebar: a rail of icons down the window's left edge (Ramu's places and the hosts footer), and beside it the
 * person's threads, one list across every host, under the title bar's logo, Search and New thread (`SidebarTitle`).
 * Nothing in it changes with the place on screen; each place's own lists and filters are in its page. Folded, only the
 * rail stays, and it takes the mark, Search and New thread at its top.
 */
export function AppSidebar({
  collapsed,
  current,
  counts,
  onPlace,
  onNewThread,
  onNewChat,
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
  /** Opens New chat; absent while chats are off, when New starts a thread with no menu. */
  onNewChat?: () => void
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
        {collapsed && <RailTop onNewThread={onNewThread} onNewChat={onNewChat} onSearch={onSearch} />}
        <PlaceIcons places={PRIMARY_PLACES} label={t('Places')} current={current} counts={counts} onPlace={onPlace} />
        <MorePlaces current={current} onPlace={onPlace} />
        <span className="flex-1" />
        <PlaceIcons places={FOOT_PLACES} label={t('Setup')} current={current} counts={counts} onPlace={onPlace} />
        {footer}
      </div>
      {!collapsed && (
        <OverlayScrollArea className="min-h-0 min-w-0 flex-1">
          <div className="flex flex-col gap-0.5 pt-0.5 pr-2.5 pb-4">{threads}</div>
        </OverlayScrollArea>
      )}
    </nav>
  )
}

/**
 * The open sidebar's part of the title bar, beside the window's controls: Ramu's logo, then Search and New (`NewButton`)
 * with their shortcuts. The logo leaves the bar draggable; the buttons opt out. A narrow sidebar keeps the
 * mark and drops the name.
 */
export function SidebarTitle({
  onNewThread,
  onNewChat,
  onSearch,
}: {
  onNewThread: () => void
  onNewChat?: () => void
  onSearch: () => void
}) {
  useLanguage()
  const search = `${t('Search')} (${formatKeys('mod+k')})`
  return (
    <div className="sidebar-title flex min-w-0 flex-1 items-center gap-1">
      <span className="flex min-w-0 flex-1 items-center pl-0.5">
        <RamuLogo size={16} nameClassName="@max-[180px]:hidden" />
      </span>
      <TitleButton label={search} onClick={onSearch}>
        <Search size={15} strokeWidth={1.6} />
      </TitleButton>
      <NewButton
        onNewThread={onNewThread}
        onNewChat={onNewChat}
        className={cn(TITLE_BUTTON_CLASS, 'sidebar-new-thread')}
        icon={<SquarePen size={15} strokeWidth={1.6} />}
      />
    </div>
  )
}

const TITLE_BUTTON_CLASS =
  'size-(--action-size) flex-none justify-center border-transparent bg-transparent p-0 text-muted-foreground [-webkit-app-region:no-drag] hover:bg-hover hover:text-foreground'

const RAIL_BUTTON_CLASS =
  'relative size-9 flex-none justify-center overflow-visible rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground'

/**
 * New, where the title bar and the folded rail start work: with chats on, a menu of New chat and New thread with their
 * shortcuts, so the person picks each time; with chats off, a plain button that starts a thread.
 */
function NewButton({
  onNewThread,
  onNewChat,
  className,
  icon,
}: {
  onNewThread: () => void
  onNewChat?: () => void
  className: string
  icon: ReactNode
}) {
  useLanguage()
  const thread = `${t('New thread')} (${formatKeys('mod+n')})`
  if (!onNewChat)
    return (
      <Button variant="ghost" size="icon-sm" className={className} aria-label={thread} onClick={onNewThread}>
        {icon}
      </Button>
    )
  return (
    <Menu
      label={t('New chat or thread')}
      icon={icon}
      className={cn(className, 'aria-expanded:bg-hover aria-expanded:text-foreground')}
      items={[
        { key: 'chat', label: t('New chat'), keys: formatKeys(NEW_CHAT_KEYS), onSelect: onNewChat },
        { key: 'thread', label: t('New thread'), keys: formatKeys('mod+n'), onSelect: onNewThread },
      ]}
    />
  )
}

function TitleButton({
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
      className={cn(TITLE_BUTTON_CLASS, className)}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/**
 * The folded rail's top: Ramu's mark, then New (`NewButton`) and Search, the two ways to start from anywhere, with their
 * shortcuts.
 */
function RailTop({
  onNewThread,
  onNewChat,
  onSearch,
}: {
  onNewThread: () => void
  onNewChat?: () => void
  onSearch: () => void
}) {
  useLanguage()
  return (
    <div className="flex flex-col items-center gap-1 pb-1">
      <span className="grid size-9 place-items-center" role="img" aria-label="Ramu">
        <RamuMark size={18} />
      </span>
      <NewButton
        onNewThread={onNewThread}
        onNewChat={onNewChat}
        className={RAIL_BUTTON_CLASS}
        icon={<SquarePen size={16} strokeWidth={1.6} />}
      />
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

/**
 * The rail's More button: a small menu of the places used less often (Issues, Routines, Artifacts), each with its icon
 * and shortcut. While one of them is on screen the button is filled, since no icon of its own shows it.
 */
function MorePlaces({ current, onPlace }: { current: Section | null; onPlace: (place: Place) => void }) {
  useLanguage()
  const items: MenuEntry[] = MORE_PLACES.flatMap((place) => {
    const shown = PLACES[place]
    if (!shown) return []
    const { label, Icon } = shown
    return [
      {
        key: place,
        label: (
          <span className="flex items-center gap-2">
            <Icon size={15} strokeWidth={1.6} />
            {t(label)}
          </span>
        ),
        keys: formatKeys(`mod+${SECTIONS.indexOf(place) + 1}`),
        selected: current === place,
        onSelect: () => onPlace(place),
      },
    ]
  })
  const active = MORE_PLACES.includes(current as Place)
  return (
    <Menu
      standard
      label={t('More')}
      icon={<Ellipsis size={16} strokeWidth={1.6} />}
      items={items}
      className={cn(
        RAIL_BUTTON_CLASS,
        'inline-flex items-center',
        active && 'bg-(--selected) text-foreground hover:bg-(--selected)',
      )}
    />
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
        RAIL_BUTTON_CLASS,
        pressed && 'bg-(--selected) text-foreground hover:bg-(--selected)',
      )}
      aria-label={label}
      aria-pressed={pressed}
      aria-description={description}
      data-place={place}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
