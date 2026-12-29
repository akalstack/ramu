import { useRef, useState, type ComponentType, type ReactNode } from 'react'
import { SECTIONS, type Section } from '@ramu/shared/sections'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import {
  ArrowLeft,
  ArrowRight,
  Blocks,
  CalendarClock,
  CircleDot,
  Ellipsis,
  FileText,
  Gauge,
  GitPullRequest,
  Inbox,
  NewThreadGlyph,
  Plus,
  ProjectGlyph,
  Search,
} from '@/icons'
import { RamuLogo } from '../Brand'
import { formatKeys, NEW_CHAT_KEYS } from '../commands'
import { CountBadge } from '@/components/count-badge'
import { t, useLanguage } from '../i18n'
import { pickThen, useChosen } from '../lib/selection'
import { Menu, type MenuEntry } from '../Menu'
import { CustomizeSidebar } from './CustomizeSidebar'
import { useSidebarLayout, type MovablePlace } from './sidebarRows'

type Place = 'needs-you' | 'threads' | MovablePlace | 'usage'

const PLACES: Record<
  'needs-you' | MovablePlace | 'usage',
  { label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }> }
> = {
  'needs-you': { label: 'Needs you', Icon: Inbox },
  pulls: { label: 'Pull requests', Icon: GitPullRequest },
  issues: { label: 'Issues', Icon: CircleDot },
  routines: { label: 'Routines', Icon: CalendarClock },
  artifacts: { label: 'Artifacts', Icon: FileText },
  customize: { label: 'Customize', Icon: Blocks },
  usage: { label: 'Usage and limits', Icon: Gauge },
}

/** ⌘1–9 follow the sections' own order, so a key stays with its place. */
const placeKeys = (place: Section) => formatKeys(`mod+${SECTIONS.indexOf(place) + 1}`)

/** What waits on the person, counted on its row. */
export interface PlaceCounts {
  needsYou: number
  pullRequests: number
}

/**
 * The sidebar, one column: Ramu's name with the notification bell and Search, then New and the places as rows, then the
 * person's threads, one list across every host, and the account at the foot. It stays the same whatever place is open.
 */
export function AppSidebar({
  current,
  starting,
  counts,
  pullRequestsText,
  onPlace,
  onNewThread,
  onNewChat,
  onSearch,
  threads,
  footer,
}: {
  /** The place marked as the one on screen. */
  current: Section
  /** What is being started on screen, if anything: New chat or New thread. */
  starting: false | 'chat' | 'thread'
  counts: PlaceCounts
  /** What the number on Pull requests counts, for its tooltip and screen readers. */
  pullRequestsText: string
  onPlace: (place: Place) => void
  /** Opens New thread, as ⌘N does. */
  onNewThread: () => void
  /** Opens New chat; absent while chats are off, when New starts a thread. */
  onNewChat?: () => void
  /** Opens the search across every host, as ⌘K does. */
  onSearch: () => void
  /** Every host's threads. */
  threads: ReactNode
  footer: ReactNode
}) {
  useLanguage()
  const layout = useSidebarLayout()
  const { rows, order } = layout
  const [customizing, setCustomizing] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const header = useRef<HTMLDivElement>(null)
  // Part of the scrolling list, so only New stays pinned.
  const places = (
    <div className="flex flex-col gap-0.5 pb-2" role="group" aria-label={t('Places')}>
      <PlaceRow
        place="needs-you"
        current={current}
        onPlace={onPlace}
        description={counts.needsYou > 0 ? t('{0} need you', { 0: counts.needsYou }) : undefined}
        meta={counts.needsYou > 0 && <CountBadge count={counts.needsYou} need cap />}
      />
      {rows.map((place) => {
        const waiting = place === 'pulls' ? counts.pullRequests : 0
        return (
          <PlaceRow
            key={place}
            place={place}
            current={current}
            onPlace={onPlace}
            description={waiting ? pullRequestsText : undefined}
            meta={waiting > 0 && <CountBadge count={waiting} need cap />}
          />
        )
      })}
      <MorePlaces
        current={current}
        rows={rows}
        order={order}
        onCustomize={() => setCustomizing(true)}
        onPlace={onPlace}
      />
      <CustomizeSidebar
        open={customizing}
        onOpenChange={setCustomizing}
        anchor={() => header.current}
        returnFocus={() => header.current?.parentElement?.querySelector<HTMLElement>('.sidebar-more') ?? null}
        layout={layout}
        items={PLACES}
      />
    </div>
  )
  return (
    <nav className="app-sidebar flex h-full min-h-0 min-w-0 flex-col" aria-label={t('Sidebar')}>
      <div ref={header} className="@container flex flex-none items-center gap-1 px-2 pb-1">
        <span className="flex min-w-0 flex-1 items-center pl-2">
          <RamuLogo size={16} nameClassName="@max-[180px]:hidden" />
        </span>
        <TitleButton label={`${t('Search')} (${formatKeys('mod+k')})`} onClick={onSearch}>
          <Search size={15} strokeWidth={1.6} />
        </TitleButton>
      </div>
      {/* The same 4px under New as above it, so its fill never touches the rows that scroll away below. */}
      <div className="flex-none px-2 pb-1">
        <div className="relative">
          <Row
            height="nav"
            className={cn(ROW_CLASS, 'sidebar-new-thread', onNewChat && 'pr-9')}
            lead={
              onNewChat ? <ProjectGlyph size={15} strokeWidth={1.6} /> : <NewThreadGlyph size={15} strokeWidth={1.6} />
            }
            title={onNewChat ? t('New project') : t('New thread')}
            selected={onNewChat ? starting === 'chat' : !!starting}
            choice={{ group: 'sidebar', key: 'new', className: 'bg-(--row-selected) hover:bg-(--row-selected-hover)' }}
            tooltip={
              onNewChat
                ? `${t('New project')} (${formatKeys(NEW_CHAT_KEYS)})`
                : `${t('New thread')} (${formatKeys('mod+n')})`
            }
            onClick={onNewChat ?? onNewThread}
          />
          {onNewChat && <NewThreadButton current={starting === 'thread'} onClick={onNewThread} />}
        </div>
      </div>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Rows fade out below the pinned New row once they scroll; it takes no space. It stays under the lines that
            stick to the top of the list (z-5 and up), which have a background of their own. */}
        <div
          aria-hidden
          data-scrolled={scrolled || undefined}
          className="sidebar-scroll-fade pointer-events-none absolute inset-x-0 top-0 z-4 h-4 bg-linear-to-b from-(--sidebar) to-transparent opacity-0 transition-opacity duration-150 data-[scrolled]:opacity-100"
        />
        <OverlayScrollArea
          // The scrollbar floats over the edge here, so the right inset equals the left one and rows reach it.
          className="min-h-0 min-w-0 flex-1 [&[data-has-overflow-y]_>_[data-slot='scroll-area-viewport']]:pr-0!"
          viewportProps={{ onScroll: (event) => setScrolled(event.currentTarget.scrollTop > 0) }}
        >
          <div className="flex flex-col gap-0.5 px-2 pb-4">
            {places}
            {threads}
          </div>
        </OverlayScrollArea>
      </div>
      <div className="flex-none px-2 pb-2">{footer}</div>
    </nav>
  )
}

/**
 * The window bar's part over the sidebar: the sidebar toggle, then Back and Forward. With the sidebar hidden it also
 * carries New, Search and the notification bell, so those stay one click away. Buttons opt out of the window drag.
 */
export function TitleNav({
  toggle,
  collapsed,
  canBack,
  canForward,
  onBack,
  onForward,
  onNewThread,
  onNewChat,
  onSearch,
}: {
  toggle: ReactNode
  collapsed: boolean
  canBack: boolean
  canForward: boolean
  onBack: () => void
  onForward: () => void
  onNewThread: () => void
  onNewChat?: () => void
  onSearch: () => void
}) {
  useLanguage()
  return (
    <div className="sidebar-title flex min-w-0 flex-1 items-center gap-1">
      {toggle}
      {!collapsed && <span className="min-w-0 flex-1" />}
      <TitleButton label={`${t('Go back')} (${formatKeys('mod+[')})`} onClick={onBack} disabled={!canBack}>
        <ArrowLeft size={15} strokeWidth={1.6} />
      </TitleButton>
      <TitleButton label={`${t('Go forward')} (${formatKeys('mod+]')})`} onClick={onForward} disabled={!canForward}>
        <ArrowRight size={15} strokeWidth={1.6} />
      </TitleButton>
      {collapsed && (
        <>
          <NewButton
            onNewThread={onNewThread}
            onNewChat={onNewChat}
            className={cn(TITLE_BUTTON_CLASS, 'sidebar-new-thread')}
            icon={onNewChat ? <Plus size={16} strokeWidth={1.6} /> : <NewThreadGlyph size={15} strokeWidth={1.6} />}
          />
          <TitleButton label={`${t('Search')} (${formatKeys('mod+k')})`} onClick={onSearch}>
            <Search size={15} strokeWidth={1.6} />
          </TitleButton>
        </>
      )}
    </div>
  )
}

const TITLE_BUTTON_CLASS =
  'size-(--action-size) flex-none justify-center border-transparent bg-transparent p-0 text-muted-foreground [-webkit-app-region:no-drag] hover:bg-hover hover:text-foreground'

/** Keyboard focus draws its edge inside the row, so the list's top never cuts it. */
const ROW_CLASS =
  'hover:bg-(--row-hover) focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-(--line-strong) focus-visible:outline-solid'

/** A place steps back behind the threads at work until it is pointed at or on screen. */
const PLACE_TEXT = '[&:not(:hover,:focus-visible)_.row-title]:text-(--text-2)'

/**
 * New thread, at the end of the New chat row in the count badges' column. It lies over the row as its sibling, so each
 * has its own hover, press and focus.
 */
function NewThreadButton({ current, onClick }: { current: boolean; onClick: () => void }) {
  const chosen = useChosen('sidebar', 'new-thread', current)
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={cn(
        'absolute top-1/2 right-[5px] -translate-y-1/2 focus-visible:text-foreground',
        chosen && 'bg-(--row-selected) text-foreground',
      )}
      aria-label={`${t('New thread')} (${formatKeys('mod+n')})`}
      aria-current={chosen || undefined}
      onClick={onClick}
    >
      <NewThreadGlyph className="size-4" strokeWidth={1.6} />
    </Button>
  )
}

/** One place as a sidebar row, its icon, name and count, filled while it is on screen. */
function PlaceRow({
  place,
  current,
  onPlace,
  meta,
  description,
}: {
  place: 'needs-you' | MovablePlace
  current: Section
  onPlace: (place: Place) => void
  meta?: ReactNode
  description?: string
}) {
  const { label, Icon } = PLACES[place]
  return (
    <Row
      height="nav"
      className={cn(ROW_CLASS, 'sidebar-place', current !== place && PLACE_TEXT)}
      lead={<Icon size={15} strokeWidth={1.6} />}
      title={t(label)}
      tooltip={`${t(label)} (${placeKeys(place)})${description ? ` · ${description}` : ''}`}
      meta={meta || undefined}
      selected={current === place}
      choice={{
        group: 'sidebar',
        key: `place:${place}`,
        className: 'bg-(--row-selected) hover:bg-(--row-selected-hover)',
      }}
      aria-description={description}
      data-place={place}
      onClick={() => onPlace(place)}
    />
  )
}

/**
 * The More row: the places not shown as rows, Usage and limits, and a choice of which places are rows. It is filled
 * while a place without a row is on screen.
 */
function MorePlaces({
  current,
  rows,
  order,
  onCustomize,
  onPlace,
}: {
  current: Section
  rows: readonly MovablePlace[]
  order: readonly MovablePlace[]
  onCustomize: () => void
  onPlace: (place: Place) => void
}) {
  useLanguage()
  const hidden = [...order.filter((place) => !rows.includes(place)), 'usage' as const]
  const items: MenuEntry[] = [
    ...hidden.map((place) => {
      const { label, Icon } = PLACES[place]
      return {
        key: place,
        label: (
          <span className="flex items-center gap-2">
            <Icon size={15} strokeWidth={1.6} />
            {t(label)}
          </span>
        ),
        keys: placeKeys(place),
        onSelect: () => pickThen('sidebar', 'more', () => onPlace(place)),
      }
    }),
    { key: 'sep', separator: true },
    {
      key: 'customize-sidebar',
      label: t('Customize sidebar…'),
      // Opened a tick later, once the menu has closed, so its closing does not count as a click outside the panel.
      onSelect: () => setTimeout(onCustomize, 0),
    },
  ]
  const active = useChosen('sidebar', 'more', (hidden as string[]).includes(current))
  return (
    <Menu
      standard
      label={t('More')}
      icon={
        <>
          <span className="grid size-[18px] flex-none place-items-center text-muted-foreground">
            <Ellipsis size={15} strokeWidth={1.6} />
          </span>
          <span className="min-w-0 truncate">{t('More')}</span>
        </>
      }
      items={items}
      className={cn(
        'sidebar-more flex h-(--row-nav) min-h-(--row-nav) w-full flex-none items-center justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-[length:var(--font-control)] font-normal text-(--text-2) hover:text-foreground',
        ROW_CLASS,
        active && 'bg-(--row-selected) text-foreground hover:bg-(--row-selected-hover)',
      )}
    />
  )
}

/**
 * New, in the window bar while the sidebar is hidden: where a host has projects, a menu of New chat and New thread with their
 * shortcuts, so the person picks each time; with none, a plain button that starts a thread.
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
      label={t('New project or thread')}
      icon={icon}
      className={cn(className, 'popup-open:bg-hover popup-open:text-foreground')}
      items={[
        { key: 'chat', label: t('New project'), keys: formatKeys(NEW_CHAT_KEYS), onSelect: onNewChat },
        { key: 'thread', label: t('New thread'), keys: formatKeys('mod+n'), onSelect: onNewThread },
      ]}
    />
  )
}

function TitleButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={TITLE_BUTTON_CLASS}
      disabled={disabled}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
