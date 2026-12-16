import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChannelKind } from '@ramu/shared/types/channels'
import type { Task } from '@ramu/shared/types'
import {
  chatHostOf,
  chatsAttention,
  chatsLayout,
  chatAppFoldKey,
  chatsParts,
  groupRows,
  needingIn,
  newlyNeeding,
  type ChatAppPart,
  type ConversationGroup,
} from '@ramu/shared/chat/conversations'
import { chatThreadsFoldKey } from '@ramu/shared/chat/threadFold'
import type { ThreadSort } from '@ramu/shared/chat/threadOrder'
import { workGroup } from '@ramu/shared/workGroups'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, MessagesSquare, Plus } from '@/icons'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { formatCount, t, useLanguage } from '../i18n'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { shortHostName } from '@ramu/shared/hostLabel'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { onHostEvent } from '../workspace/workspace'
import { deviceStorage } from '../deviceStorage'
import { useSectionFolded } from './SidebarThreadsSection'

/** Whether the Chats section is folded, remembered on this device across windows and restarts. */
export const CHATS_FOLDED_KEY = 'ramu.chats-folded'

/** Where whether a chat's threads are folded is kept, per chat, on this device across windows and restarts. */
const chatThreadsKey = (host: string, chatId: string) => `ramu.${chatThreadsFoldKey(host, chatId)}`

/** Whether a chat's threads are folded away under it; they show by default. */
export const useChatThreadsFolded = (host: string, chatId: string) => useSectionFolded(chatThreadsKey(host, chatId))

/**
 * Collapse all or Expand all for the chats with threads under them: Collapse all while any of them shows its threads,
 * Expand all once every one is folded.
 */
function useFoldAll(groups: readonly ConversationGroup<Task>[]) {
  const keys = groups.flatMap((group) =>
    group.tasks.filter((task) => group.work[task.id]?.length).map((task) => chatThreadsKey(group.host, task.id)),
  )
  const joined = keys.join('\n')
  const anyOpen = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed.startsWith('ramu.chat-threads-folded:') && listener()),
    () => joined.split('\n').some((key) => key && deviceStorage.getItem(key) !== '1'),
    () => true,
  )
  if (!keys.length) return null
  return {
    collapse: anyOpen,
    run: () => keys.forEach((key) => (anyOpen ? deviceStorage.setItem(key, '1') : deviceStorage.removeItem(key))),
  }
}

const channelsKey = (host: string) => ipcQueryKeyOn(host, 'channels.list')

/**
 * Whether each host keeps chats in the app, read with its chat apps and read again when its settings change; undefined
 * while unknown or offline, and false on a host too old to have them.
 */
export function useInAppChatHosts(hosts: readonly string[]): (host: string) => boolean | undefined {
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
  return (host) => {
    const summary = on.get(host)
    return summary ? summary.inAppChat === true : undefined
  }
}

/**
 * Where New chat starts among `hosts`: `preferred` when it keeps chats in the app, else the first that does; null while
 * none is known to, so no new-chat entry is offered.
 */
export function useChatHost(hosts: readonly string[], preferred: string): string | null {
  return chatHostOf(hosts, useInAppChatHosts(hosts), preferred)
}

/**
 * The Chats section that leads the sidebar, above Threads: the person's chats inside the app in one list with no
 * heading, then each linked chat app's conversations as a group that folds under the app's name, mark and count; the
 * most recently active first, each chat with the threads it started under it. A conversation stays here whatever it is
 * doing; the folded heading carries its status mark when one needs the person or runs. It grows with what it lists and
 * the whole sidebar scrolls, so a chat's threads show in full under it.
 */
export function SidebarChats({
  groups,
  hosts,
  preferred,
  quiet,
  sort = 'auto',
  rows,
}: {
  groups: ConversationGroup<Task>[]
  hosts: readonly string[]
  /** The host on screen, where "+" starts a chat when it keeps them. */
  preferred: string
  /** Filtering: no Start a chat row, and a line saying so when no chat matches. */
  quiet: boolean
  sort?: ThreadSort
  /** Draws a list of rows: each chat, then the threads reporting to it one level in. */
  rows: (rows: { task: Task; depth: number }[]) => ReactNode
}) {
  useLanguage()
  const inAppOn = useInAppChatHosts(hosts)
  const layout = chatsLayout(groups, hosts, inAppOn, preferred)
  const [folded, setFolded] = useSectionFolded(CHATS_FOLDED_KEY)
  const { select } = useHostSelection()
  const body = useId()
  const foldAll = useFoldAll(layout.shown ? layout.groups : [])
  if (!layout.shown) return null
  const chatHost = layout.chatHost
  // Opens a new chat's screen; the chat itself is made on the host when its first message is sent.
  const start = () => {
    if (!chatHost) return
    select(chatHost, { kind: 'new', projectId: NEW_CHAT })
  }
  const attention = chatsAttention(
    layout.groups.flatMap((group) => groupRows(group).map((row) => row.task)),
    (task) => workGroup(task, task.goalState),
  )
  const closed = layout.heading && folded
  const parts = chatsParts(layout.groups, sort)
  return (
    <div className="flex flex-col pb-1" aria-label={t('Chats')} role="group">
      {layout.heading && (
        <SectionHead title={t('Chats')} open={!folded} onToggle={() => setFolded(!folded)} controls={body}>
          {closed && attention && (
            <StatusGlyph
              status={attention}
              size={12}
              label={attention === 'needs-you' ? t('A chat needs you') : t('A chat is working')}
            />
          )}
          {foldAll && !closed && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={foldAll.collapse ? t("Collapse all chats' threads") : t("Expand all chats' threads")}
              title={foldAll.collapse ? t("Collapse all chats' threads") : t("Expand all chats' threads")}
              onClick={foldAll.run}
            >
              {foldAll.collapse ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('New chat')}
            onClick={start}
          >
            <Plus size={14} />
          </Button>
        </SectionHead>
      )}
      {!closed && (
        <div id={body} className="flex flex-col gap-0.5">
          {rows(parts.own)}
          {/* Where the chats in the app list, above the chat apps' groups. */}
          {layout.startRow && !quiet && (
            <Row
              height="nav"
              lead={<Plus size={14} aria-hidden />}
              title={t('Start a chat')}
              className="hover:bg-(--row-hover) [&_.row-title]:text-muted-foreground"
              onClick={start}
            />
          )}
          {parts.apps.map((part) => (
            <AppGroup key={part.group.key} part={part} quiet={quiet}>
              {rows(part.rows)}
            </AppGroup>
          ))}
          {quiet && layout.heading && layout.groups.length === 0 && (
            <p className="m-0 px-2 py-1 text-caption text-muted-foreground">{t('No chats match these filters')}</p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * One linked chat app's conversations under its name, mark and count ("Telegram · 4"), which fold away, remembered per
 * group on this device across windows and restarts. Folded, the heading carries a status mark while a chat inside
 * needs the person or runs, and the group opens by itself when one starts needing the person. A filter shows its
 * matches whatever the fold says. Two hosts linking the same app each name their host.
 */
function AppGroup({ part, quiet, children }: { part: ChatAppPart<Task>; quiet: boolean; children: ReactNode }) {
  useLanguage()
  const { group, rows } = part
  const computers = useComputers()?.computers ?? []
  const host = computers.find((entry) => entry.id === group.host)
  const kind = useChannelKind(group.host, group.channelId, host?.status !== 'offline')
  const [folded, setFolded] = useSectionFolded(`ramu.${chatAppFoldKey(group)}`)
  const body = useId()
  const need = (task: Task) => workGroup(task, task.goalState)
  const attention = chatsAttention(
    rows.map((row) => row.task),
    need,
  )
  const needing = needingIn(rows, need).join('\n')
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    const ids = needing ? needing.split('\n') : []
    const before = seen.current
    seen.current = new Set(ids)
    if (folded && newlyNeeding(before, ids)) setFolded(false)
  }, [needing, folded, setFolded])
  const open = !folded || quiet
  const name = part.namesHost && host ? `${group.name} · ${shortHostName(host.name)}` : group.name
  return (
    <div role="group" aria-label={name}>
      <div className="flex h-7 items-center gap-1.5 px-2 text-caption text-muted-foreground">
        <SidebarDisclosureButton
          className="-ml-1 h-6 w-auto min-w-0 shrink gap-1.5 overflow-hidden px-1 py-0 text-[length:var(--font-caption)] font-normal"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setFolded(!folded)}
        >
          {kind ? <BrandIcon brand={kind} size={12} /> : <MessagesSquare size={12} aria-hidden />}
          <span className="truncate" title={name}>
            {name}
          </span>
          <span className="flex-none tabular-nums">· {formatCount(part.count)}</span>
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
            label={attention === 'needs-you' ? t('A chat needs you') : t('A chat is working')}
          />
        )}
      </div>
      {open && (
        <div id={body} className="flex flex-col gap-0.5">
          {children}
        </div>
      )}
    </div>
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
