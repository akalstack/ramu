import { useRef, useState, type ComponentType, type ReactNode, type Ref } from 'react'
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
  Ellipsis,
  CircleDot,
  FileText,
  Gauge,
  GitPullRequest,
  Inbox,
  Search,
  SquarePen,
} from '@/icons'
import { RamuLogo } from '../Brand'
import { formatKeys, NEW_CHAT_KEYS } from '../commands'
import { CountBadge } from '@/components/count-badge'
import { t, useLanguage } from '../i18n'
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
 * person's threads, one list across every host, and the account at the foot. A place with its own list (Customize) puts
 * that list where the threads are, under a row that goes back to them.
 */
export function AppSidebar({
  current,
  counts,
  onPlace,
  onNewThread,
  onNewChat,
  onSearch,
  listSlot,
  threads,
  footer,
}: {
  /** The place marked as the one on screen. */
  current: Section
  counts: PlaceCounts
  onPlace: (place: Place) => void
  /** Opens New thread, as ⌘N does. */
  onNewThread: () => void
  /** Opens New chat; absent while chats are off, when New starts a thread. */
  onNewChat?: () => void
  /** Opens the search across every host, as ⌘K does. */
  onSearch: () => void
  /** Where a place's own list is drawn. */
  listSlot?: Ref<HTMLDivElement>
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
  const ownList = current === 'customize'
  // Part of the scrolling list, so only New stays pinned; while a place's own list is drawn they stay put above it.
  const places = (
    <div
      className={cn('flex flex-col gap-0.5', ownList ? 'flex-none px-2 pb-2' : 'pb-2')}
      role="group"
      aria-label={t('Places')}
    >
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
            description={waiting ? t('{0} pull requests', { 0: waiting }) : undefined}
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
      <div className="flex-none px-2 pb-2">
        <Row
          height="nav"
          className={cn(ROW_CLASS, 'sidebar-new-thread')}
          lead={<SquarePen size={15} strokeWidth={1.6} />}
          title={onNewChat ? t('New chat') : t('New thread')}
          tooltip={
            onNewChat
              ? `${t('New chat')} (${formatKeys(NEW_CHAT_KEYS)})`
              : `${t('New thread')} (${formatKeys('mod+n')})`
          }
          onClick={onNewChat ?? onNewThread}
        />
      </div>
      {ownList && places}
      {ownList && (
        <div className="flex-none px-2">
          <Row
            height="nav"
            className={ROW_CLASS}
            lead={<ArrowLeft size={15} strokeWidth={1.6} />}
            title={t('Back to threads')}
            tooltip={`${t('Back to threads')} (${placeKeys('threads')})`}
            onClick={() => onPlace('threads')}
          />
        </div>
      )}
      <div ref={listSlot} className={cn('min-h-0 flex-1 flex-col', ownList ? 'flex' : 'hidden')} />
      {/* Kept mounted while a place's list takes its spot, so the filter and the scroll are where the person left them. */}
      <div className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col', ownList && 'hidden')}>
        {/* The hairline under the pinned New row shows only once rows have slid under it; it takes no space. */}
        <div
          aria-hidden
          data-scrolled={scrolled || undefined}
          className="sidebar-scroll-divider pointer-events-none absolute inset-x-0 top-0 z-50 h-px bg-(--line) opacity-0 transition-opacity duration-150 data-[scrolled]:opacity-100"
        />
        <OverlayScrollArea
          // The scrollbar floats over the edge here, so the right inset equals the left one and rows reach it.
          className="min-h-0 min-w-0 flex-1 [&[data-has-overflow-y]_>_[data-slot='scroll-area-viewport']]:pr-0!"
          viewportProps={{ onScroll: (event) => setScrolled(event.currentTarget.scrollTop > 0) }}
        >
          <div className="flex flex-col gap-0.5 px-2 pt-0.5 pb-4">
            {!ownList && places}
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
            icon={<SquarePen size={15} strokeWidth={1.6} />}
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

const ROW_CLASS = 'hover:bg-(--row-hover)'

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
      className={cn(ROW_CLASS, 'sidebar-place', current === place && 'hover:bg-(--selected)')}
      lead={<Icon size={15} strokeWidth={1.6} />}
      title={t(label)}
      tooltip={`${t(label)} (${placeKeys(place)})`}
      meta={meta || undefined}
      selected={current === place}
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
        onSelect: () => onPlace(place),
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
  const active = (hidden as string[]).includes(current)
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
        'sidebar-more flex h-(--row-nav) min-h-(--row-nav) w-full flex-none items-center justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-[length:var(--font-control)] font-normal text-foreground hover:bg-(--row-hover)',
        active && 'bg-(--selected) hover:bg-(--selected)',
      )}
    />
  )
}

/**
 * New, in the window bar while the sidebar is hidden: with chats on, a menu of New chat and New thread with their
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
