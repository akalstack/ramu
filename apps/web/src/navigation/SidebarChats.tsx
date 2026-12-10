import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChannelKind } from '@ramu/shared/types/channels'
import type { Task } from '@ramu/shared/types'
import { chatsAttention, chatsLayout, groupRows, type ConversationGroup } from '@ramu/shared/chat/conversations'
import { workGroup } from '@ramu/shared/workGroups'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { MessagesSquare, MoreHorizontal, Plus } from '@/icons'
import { RamuGlyph } from '../Brand'
import { deviceStorage } from '../deviceStorage'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Menu } from '../Menu'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { useComputers } from '../workspace/computers'
import { onHostEvent } from '../workspace/workspace'

/** Whether the Chats section is folded, remembered on this device across windows and restarts. */
const FOLDED_KEY = 'ramu.chats-folded'

function useFolded(): [boolean, (folded: boolean) => void] {
  const folded = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((key) => key === FOLDED_KEY && listener()),
    () => deviceStorage.getItem(FOLDED_KEY) === '1',
    () => false,
  )
  return [folded, (next) => (next ? deviceStorage.setItem(FOLDED_KEY, '1') : deviceStorage.removeItem(FOLDED_KEY))]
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

/** Starts a chat on `host` and opens it; with chats off there, turns them on first. */
export async function startChat(host: string, open: (host: string, taskId: string) => void): Promise<void> {
  const { taskId } = await queryInvokerFor(host)('chats.start')
  open(host, taskId)
}

/**
 * The Chats section that leads the thread list: the person's chats inside the app, then each linked chat app's
 * conversations under the app's name and mark. A conversation stays here whatever it is doing; the folded heading
 * carries its status mark when one needs the person or runs. It takes at most about 40% of the list and scrolls inside.
 */
export function SidebarChats({
  groups,
  hosts,
  preferred,
  many,
  quiet,
  open,
  rows,
}: {
  groups: ConversationGroup<Task>[]
  hosts: readonly string[]
  /** The host on screen, where "+" starts a chat when it keeps them. */
  preferred: string
  many: boolean
  /** Filtering or listing archived threads: no Start a chat row. */
  quiet: boolean
  open: (host: string, taskId: string) => void
  /** Draws a group's rows: each chat, then the threads reporting to it one level in. */
  rows: (rows: { task: Task; depth: number }[]) => ReactNode
}) {
  useLanguage()
  const inAppOn = useInAppChatHosts(hosts)
  const layout = chatsLayout(groups, hosts, inAppOn, preferred)
  const [folded, setFolded] = useFolded()
  const [error, setError] = useState<string | null>(null)
  const queries = useQueryClient()
  const body = useId()
  if (!layout.shown) return null
  const chatHost = layout.chatHost
  const start = () => {
    if (!chatHost) return
    setError(null)
    void startChat(chatHost, open).catch((cause: unknown) =>
      setError(`${t('Could not start a chat')}: ${errorText(cause)}`),
    )
  }
  const attention = chatsAttention(
    layout.groups.flatMap((group) => groupRows(group).map((row) => row.task)),
    (task) => workGroup(task, task.goalState),
  )
  const closed = layout.heading && folded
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
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('New chat')}
            onClick={start}
          >
            <Plus size={14} />
          </Button>
          <Menu
            standard
            label={t('Chats actions')}
            align="end"
            className={ICON_BUTTON_CLASS}
            icon={<MoreHorizontal size={14} />}
            items={[
              {
                key: 'off',
                label: t('Turn off chat in Ramu'),
                onSelect: () => {
                  setError(null)
                  void queryInvokerFor(chatHost!)('chats.enable', false).then(
                    () => queries.invalidateQueries({ queryKey: channelsKey(chatHost!) }),
                    (cause: unknown) => setError(errorText(cause)),
                  )
                },
              },
            ]}
          />
        </SectionHead>
      )}
      {error && <p className="m-0 px-2 pb-1 text-caption text-bad">{error}</p>}
      {!closed && (
        <div id={body} className="flex max-h-[40vh] flex-col gap-0.5 overflow-y-auto">
          {layout.groups.map((group) => (
            <ConversationHeading key={group.key} group={group} many={many}>
              {rows(groupRows(group))}
            </ConversationHeading>
          ))}
          {layout.startRow && !quiet && (
            <Row
              height="nav"
              lead={<Plus size={14} aria-hidden />}
              title={t('Start a chat')}
              className="hover:bg-(--row-hover) [&_.row-title]:text-muted-foreground"
              onClick={start}
            />
          )}
        </div>
      )}
    </div>
  )
}

/** A group's quiet heading: Ramu's mark for its own chats, or a chat app's name and mark. */
function ConversationHeading({
  group,
  many,
  children,
}: {
  group: ConversationGroup<Task>
  many: boolean
  children: ReactNode
}) {
  const computers = useComputers()?.computers ?? []
  const host = computers.find((entry) => entry.id === group.host)
  const kind = useChannelKind(group.host, group.channelId, group.kind === 'chat-app' && host?.status !== 'offline')
  const name = group.kind === 'in-app' ? (many && host ? t('Chat on {0}', { 0: host.name }) : t('Chat')) : group.name
  return (
    <div>
      <div className="flex h-7 items-end gap-1.5 px-2 pb-1 text-[length:var(--font-caption)] text-muted-foreground">
        {group.kind === 'in-app' ? (
          <RamuGlyph size={12} />
        ) : kind ? (
          <BrandIcon brand={kind} size={12} />
        ) : (
          <MessagesSquare size={12} aria-hidden />
        )}
        <span className="truncate">{name}</span>
      </div>
      {children}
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
