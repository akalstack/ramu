import { useEffect, useId, useState, type ReactNode } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChannelKind } from '@ramu/shared/types/channels'
import type { Task } from '@ramu/shared/types'
import {
  chatsAttention,
  isInAppChat,
  chatsLayout,
  chatAppFoldKey,
  chatsParts,
  projectGroupFoldKey,
  groupRows,
  type ChatAppPart,
  type ProjectGroupPart,
  type ConversationGroup,
} from '@ramu/shared/chat/conversations'
import { TIDY_UP_MIN } from '@ramu/shared/chat/tidyUp'
import type { ThreadSort } from '@ramu/shared/chat/threadOrder'
import { workGroup } from '@ramu/shared/workGroups'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { ChevronDown, Ellipsis, LayoutList, MessagesSquare, Plus } from '@/icons'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { formatCount, t, useLanguage } from '../i18n'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { shortHostName } from '@ramu/shared/hostLabel'
import { useComputers } from '../workspace/computers'
import { onHostEvent } from '../workspace/workspace'
import { afterMenuCloses, Menu, useContextMenu, type MenuEntry } from '../Menu'
import { useRevealOnArrival } from './folds'
import { GroupNameDialog } from './GroupNameDialog'
import { openTidyUp } from './openTidyUp'
import { removeGroup, renameGroup } from './projectGroups'
import { groupDragId, NoGroupDrop, SortableArea, SortableItem, SortableRows } from './SortableList'
import { useSectionFolded } from './SidebarThreadsSection'

/** Whether the Chats section is folded, remembered on this device across windows and restarts. */
export const CHATS_FOLDED_KEY = 'ramu.chats-folded'

const channelsKey = (host: string) => ipcQueryKeyOn(host, 'channels.list')

/**
 * Whether each host keeps chats in the app, read with its chat apps and read again when its settings change; undefined
 * while unknown or offline, and false on a host too old to have them.
 */
export function useInAppChatHosts(hosts: readonly string[]): (host: string) => boolean | undefined {
  const summaryOf = useChannelSummaries(hosts)
  return (host) => {
    const summary = summaryOf(host)
    return summary ? summary.inAppChat === true : undefined
  }
}

/** The same, counting only hosts whose projects can start from an issue. */
export function useIssueProjectHosts(hosts: readonly string[]): (host: string) => boolean | undefined {
  const summaryOf = useChannelSummaries(hosts)
  return (host) => {
    const summary = summaryOf(host)
    return summary ? summary.inAppChat === true && summary.issueProjects === true : undefined
  }
}

function useChannelSummaries(hosts: readonly string[]) {
  const computers = useComputers()?.computers ?? []
  const queries = useQueryClient()
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: channelsKey(host),
      queryFn: () => queryInvokerFor(host)('channels.list'),
      enabled: computers.find((entry) => entry.id === host)?.status !== 'offline',
      staleTime: 5 * 60_000,
    })),
  })
  const shown = hosts.join('\n')
  useEffect(() => {
    const offs = shown
      .split('\n')
      .filter(Boolean)
      .map((host) =>
        onHostEvent(host, 'settings:changed', () => void queries.invalidateQueries({ queryKey: channelsKey(host) })),
      )
    return () => offs.forEach((off) => off())
  }, [shown, queries])
  const on = new Map(hosts.map((host, index) => [host, results[index]?.data]))
  return (host: string) => on.get(host)
}

/**
 * The Chats section that leads the sidebar, above Threads: the person's chats inside the app in one list with no
 * heading, then those the person put in groups of their own, then each linked chat app's conversations as a group that folds under the app's name, mark and count; the
 * most recently active first. A conversation stays here whatever it is doing; the folded heading carries its status mark
 * when one, or a thread it started, needs the person or runs.
 */
export function SidebarChats({
  groups,
  hosts,
  onNewChat,
  quiet,
  sort = 'auto',
  selected,
  onDrop,
  starting,
  startingShown = null,
  rows,
}: {
  groups: ConversationGroup<Task>[]
  hosts: readonly string[]
  /** Opens New chat, as its shortcut does; the chat itself is made when its first message is sent. */
  onNewChat?: () => void
  /** Filtering: no Start a chat row, and a line saying so when no chat matches. */
  quiet: boolean
  sort?: ThreadSort
  /** The thread on screen. */
  selected: string | null
  /** A project or a group's heading was dropped on another row or heading; absent while nothing can be dragged. */
  onDrop?: (from: string, to: string) => void
  /** The rows of projects just sent, which lead the section until they are listed. */
  starting?: ReactNode
  /** The one of them whose page is on screen. */
  startingShown?: string | null
  /**
   * Draws a list's chats, given with the threads each started after it. The projects' own list and their groups are
   * dragged between, so those are `shared`: they are drawn inside one drag area.
   */
  rows: (rows: { task: Task; depth: number }[], part: string, shared: boolean) => ReactNode
}) {
  useLanguage()
  const inAppOn = useInAppChatHosts(hosts)
  const layout = chatsLayout(groups, hosts, inAppOn, null)
  const [folded, setFolded] = useSectionFolded(CHATS_FOLDED_KEY)
  const body = useId()
  const closed = layout.heading && folded
  const listed = layout.shown ? layout.groups.flatMap((group) => groupRows(group).map((row) => row.task)) : []
  const current = closed && listed.some((task) => task.id === selected)
  useRevealOnArrival(selected, current, () => setFolded(false))
  useRevealOnArrival(startingShown, closed && !!startingShown, () => setFolded(false))
  if (!layout.shown) return null
  const attention = chatsAttention(listed, (task) => workGroup(task, task.goalState))
  const parts = chatsParts(layout.groups, sort)
  return (
    <div className="flex flex-col pb-1" aria-label={t('Projects')} role="group">
      {layout.heading && (
        <SectionHead
          title={t('Projects')}
          open={!folded}
          current={current}
          onToggle={() => setFolded(!folded)}
          controls={body}
        >
          {closed && attention && (
            <StatusGlyph
              status={attention}
              size={12}
              label={attention === 'needs-you' ? t('A conversation needs you') : t('A conversation is working')}
            />
          )}
          {listed.filter(isInAppChat).length >= TIDY_UP_MIN && (
            <Menu
              standard
              label={t('{0} actions', { 0: t('Projects') })}
              icon={<Ellipsis size={14} />}
              items={[{ key: 'tidy-up', label: t('Tidy up…'), onSelect: () => afterMenuCloses(openTidyUp) }]}
              align="end"
              className={ICON_BUTTON_CLASS}
            />
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('New project')}
            onClick={onNewChat}
          >
            <Plus size={14} />
          </Button>
        </SectionHead>
      )}
      {!closed && (
        <div id={body} className="flex flex-col gap-0.5">
          {starting}
          <SortableArea onMove={(from, to) => onDrop?.(from, to)}>
            {rows(parts.own, 'own', true)}
            {parts.own.length === 0 && parts.groups.length > 0 && !quiet && <NoGroupDrop />}
            <SortableRows headings ids={parts.groups.map((part) => groupDragId(part.group.id))}>
              {parts.groups.map((part) => (
                <OwnGroup
                  key={part.group.id}
                  part={part}
                  quiet={quiet}
                  selected={selected}
                  draggable={!!onDrop && parts.groups.length > 0}
                >
                  {rows(part.rows, `group:${part.group.id}`, true)}
                </OwnGroup>
              ))}
            </SortableRows>
          </SortableArea>
          {/* Where the chats in the app list, above the chat apps' groups. */}
          {layout.startRow && !quiet && (
            <Row
              height="nav"
              lead={<Plus size={14} aria-hidden />}
              title={t('Start a project')}
              className="hover:bg-(--row-hover) [&_.row-title]:text-muted-foreground"
              onClick={onNewChat}
            />
          )}
          {parts.apps.map((part) => (
            <AppGroup key={part.group.key} part={part} quiet={quiet} selected={selected}>
              {rows(part.rows, part.group.key, false)}
            </AppGroup>
          ))}
          {quiet && layout.heading && layout.groups.length === 0 && (
            <p className="m-0 px-2 py-1 text-caption text-muted-foreground">{t('No projects match these filters')}</p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A group in the section, under its name, mark and count ("Telegram · 4"), which folds away, remembered per group on
 * this device across windows and restarts. Folded, the heading carries a status mark while a chat inside needs the
 * person or runs, and stays folded until the person opens it or goes to a chat inside. A filter shows its matches
 * whatever the fold says.
 */
function FoldingGroup({
  name,
  icon,
  count,
  foldKey,
  tasks,
  quiet,
  selected,
  heading = (row) => row,
  actions,
  children,
}: {
  name: string
  icon: ReactNode
  count: number
  foldKey: string
  tasks: readonly Task[]
  quiet: boolean
  selected: string | null
  /** Wraps the heading, where it can be dragged. */
  heading?: (row: ReactNode) => ReactNode
  /** Its menu, at the end of the heading. */
  actions?: ReactNode
  children: ReactNode
}) {
  useLanguage()
  const [folded, setFolded] = useSectionFolded(foldKey)
  const body = useId()
  const attention = chatsAttention(tasks, (task) => workGroup(task, task.goalState))
  const current = folded && !quiet && tasks.some((task) => task.id === selected)
  useRevealOnArrival(selected, current, () => setFolded(false))
  const open = !folded || quiet
  return (
    <div role="group" aria-label={name}>
      {heading(
        <div className="group/head row-fill flex h-7 items-center gap-1.5 rounded-(--radius-row) px-2 text-caption text-muted-foreground">
          <SidebarDisclosureButton
            className="row-main -ml-1 h-6 w-auto min-w-0 shrink gap-1.5 overflow-hidden px-1 py-0 text-[length:var(--font-caption)] font-normal aria-[current=true]:text-foreground"
            aria-expanded={open}
            aria-current={current || undefined}
            aria-controls={body}
            data-group-heading
            onClick={() => setFolded(!folded)}
          >
            {icon}
            <span className="truncate" title={name}>
              {name}
            </span>
            <span className="flex-none tabular-nums">· {formatCount(count)}</span>
            <ChevronDown
              size={12}
              aria-hidden="true"
              className={`flex-none transition-transform ${open ? '' : '-rotate-90'}`}
            />
          </SidebarDisclosureButton>
          {!open && attention && (
            <StatusGlyph
              status={attention}
              size={12}
              label={attention === 'needs-you' ? t('A conversation needs you') : t('A conversation is working')}
            />
          )}
          {actions}
        </div>,
      )}
      {open && (
        <div id={body} className="flex flex-col gap-0.5">
          {children}
        </div>
      )}
    </div>
  )
}

/** One linked chat app's conversations. Two hosts linking the same app each name their host. */
function AppGroup({
  part: { group, rows, count, namesHost },
  quiet,
  selected,
  children,
}: {
  part: ChatAppPart<Task>
  quiet: boolean
  selected: string | null
  children: ReactNode
}) {
  const computers = useComputers()?.computers ?? []
  const host = computers.find((entry) => entry.id === group.host)
  const kind = useChannelKind(group.host, group.channelId, host?.status !== 'offline')
  return (
    <FoldingGroup
      name={namesHost && host ? `${group.name} · ${shortHostName(host.name)}` : group.name}
      icon={kind ? <BrandIcon brand={kind} size={12} /> : <MessagesSquare size={12} aria-hidden />}
      count={count}
      foldKey={`ramu.${chatAppFoldKey(group)}`}
      tasks={rows.map((row) => row.task)}
      quiet={quiet}
      selected={selected}
    >
      {children}
    </FoldingGroup>
  )
}

/** A group the person made: dragged by its heading, with its menu there and on a right-click. */
function OwnGroup({
  part: { group, rows, count },
  quiet,
  selected,
  draggable,
  children,
}: {
  part: ProjectGroupPart<Task>
  quiet: boolean
  selected: string | null
  draggable: boolean
  children: ReactNode
}) {
  useLanguage()
  const [renaming, setRenaming] = useState(false)
  const items: MenuEntry[] = [
    { key: 'rename', label: t('Rename…'), onSelect: () => afterMenuCloses(() => setRenaming(true)) },
    { key: 'tidy-up', label: t('Tidy up…'), onSelect: () => afterMenuCloses(openTidyUp) },
    { key: 'ungroup', label: t('Ungroup'), onSelect: () => removeGroup(group.id) },
  ]
  const label = t('{0} actions', { 0: group.name })
  const context = useContextMenu(label, items)
  return (
    <>
      <FoldingGroup
        name={group.name}
        icon={<LayoutList size={12} aria-hidden />}
        count={count}
        foldKey={`ramu.${projectGroupFoldKey(group)}`}
        tasks={rows.map((row) => row.task)}
        quiet={quiet}
        selected={selected}
        heading={(row) => (
          <SortableItem id={groupDragId(group.id)} title={group.name} disabled={!draggable} byKeyboard={draggable}>
            <div onContextMenu={context.onContextMenu}>{row}</div>
          </SortableItem>
        )}
        actions={
          <span className="-mr-2 ml-auto flex flex-none opacity-0 group-hover/head:opacity-100 group-has-focus-visible/head:opacity-100 has-aria-expanded:opacity-100">
            <Menu
              standard
              label={label}
              icon={<Ellipsis size={14} />}
              items={items}
              align="end"
              className={ICON_BUTTON_CLASS}
            />
          </span>
        }
      >
        {children}
      </FoldingGroup>
      {context.menu}
      {renaming && (
        <GroupNameDialog
          name={group.name}
          onSave={(name) => renameGroup(group.id, name)}
          onClose={() => setRenaming(false)}
        />
      )}
    </>
  )
}

/** A linked chat app's kind on a host, so its conversations show that app's mark. */
function useChannelKind(host: string, id: string, enabled: boolean): ChannelKind | undefined {
  const channels = useQuery({
    queryKey: channelsKey(host),
    queryFn: () => queryInvokerFor(host)('channels.list'),
    enabled,
    staleTime: 5 * 60_000,
  })
  return channels.data?.channels.find((channel) => channel.id === id)?.kind
}
