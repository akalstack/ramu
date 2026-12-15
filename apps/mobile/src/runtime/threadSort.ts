import { translate } from '@ramu/shared/i18n'
import { placesByHost, type ThreadSort } from '@ramu/shared/chat/threadOrder'
import { chatsLayout, chatsSection, groupRows, isUnwrittenChat } from '@ramu/shared/chat/conversations'
import { autoOrder } from '@ramu/shared/chat/threadFold'
import { splitDone } from './threadGroups'
import type { Store } from './store'
import { showError } from './toast'
import type { Chat } from './types'

/**
 * Where this phone remembers how it sorts its lists. The dragged order itself lives with each thread on its host, so
 * every device that picks Manual reads the same one.
 */
export const THREAD_SORT_KEY = 'pref-device:thread-sort'

export const threadSortOf = (drafts: Record<string, string> | undefined): ThreadSort =>
  drafts?.[THREAD_SORT_KEY] === 'manual' ? 'manual' : 'auto'

/**
 * The first time the lists are sorted by hand they start as they stood, rather than by age: the automatic order is
 * saved once, and only while nothing has a place yet.
 */
export function startManualOrder(
  store: () => Pick<Store, 'changeChat' | 'invoke' | 'isOnline' | 'language'>,
  threads: readonly Chat[],
  hosts: readonly string[],
  inAppOn: (host: string) => boolean | undefined,
  preferred: string | null,
) {
  if (threads.some((chat) => chat.position != null)) return
  const recent = [...threads].sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const section = chatsSection(
    recent,
    (chat) => chat.computerId,
    (chat) => chat.taskId,
  )
  const inChats = new Set(
    chatsLayout(section.groups, hosts, inAppOn, preferred).groups.flatMap((group) =>
      groupRows(group).map((row) => row.task.id),
    ),
  )
  saveThreadOrder(
    store,
    autoOrder(section.groups, splitDone(recent.filter((chat) => !inChats.has(chat.id) && !isUnwrittenChat(chat))).open),
  )
}

/**
 * Saves a dragged order: each host is told its own threads' places in the list as shown, and the rows move at once. A
 * host that cannot be reached keeps the places it had; a refusal puts the rows back and says why.
 */
export function saveThreadOrder(
  store: () => Pick<Store, 'changeChat' | 'invoke' | 'isOnline' | 'language'>,
  ordered: readonly Chat[],
) {
  const hosts = placesByHost(
    ordered,
    (chat) => chat.computerId,
    (chat) => chat.taskId,
  )
  for (const [host, places] of hosts) {
    if (!store().isOnline(host)) continue
    let saved: Promise<unknown> | undefined
    const call = () => (saved ??= store().invoke(host, 'tasks.reorder', places))
    const rows = new Map(ordered.filter((chat) => chat.computerId === host).map((chat) => [chat.taskId, chat.id]))
    void Promise.all(
      places.map(([taskId, position]) => store().changeChat(rows.get(taskId)!, { position }, call)),
    ).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      showError(
        translate(
          store().language,
          message.includes('Unknown method') ? 'Update Ramu on that computer to sort by dragging.' : message,
        ),
      )
    })
  }
}
