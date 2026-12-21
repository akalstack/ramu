import { createContext, useContext, useRef, type ReactNode } from 'react'
import { isHostRow } from '@ramu/shared/needsYou'
import {
  NEEDS_YOU_ORDER,
  nextWaiting,
  nextWaitingPhrase,
  waitingThreads,
  type NeedsYouPlace,
  type WaitingThread,
} from '@ramu/shared/needsYouOrder'
import { isConversation } from '@ramu/shared/chat/conversations'
import { Button } from '@/components/desktop-button'
import { ArrowRight } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import type { useNeedsYouItems } from './useNeedsYouItems'

type Items = ReturnType<typeof useNeedsYouItems>

/** The threads Needs you's items are about, each with its place; items no thread opens for are left out. */
function waitingEntries(items: Items): (WaitingThread & { place: NeedsYouPlace })[] {
  const rows = NEEDS_YOU_ORDER.flatMap((place) =>
    items.groups[place].flatMap((row) =>
      isHostRow(row) ? [] : [{ host: row.chat.computerId, taskId: row.chat.taskId, place }],
    ),
  )
  const notices = (place: NeedsYouPlace, list: Items['reminders']) =>
    list.flatMap(({ host, notice }) => (notice.taskId ? [{ host, taskId: notice.taskId, place }] : []))
  const chats = new Set(
    items.hosts.flatMap(({ id, data }) => (data?.tasks ?? []).filter(isConversation).map((task) => `${id}:${task.id}`)),
  )
  return [
    ...rows,
    ...items.held.map(({ host, held }) => ({ host, taskId: held.taskId, place: 'held' as const })),
    ...notices('reminders', items.reminders),
  ].map((entry) => ({ ...entry, chat: chats.has(`${entry.host}:${entry.taskId}`) }))
}

const OrderCtx = createContext<readonly WaitingThread[]>([])

const sameOrder = (a: readonly WaitingThread[], b: readonly WaitingThread[]) =>
  a.length === b.length &&
  a.every(
    (entry, index) =>
      entry.host === b[index]?.host && entry.taskId === b[index]?.taskId && entry.chat === b[index]?.chat,
  )

/**
 * The threads waiting on the person, from the shell's one read of Needs you, for every thread's Next waiting. The value
 * changes only when the order does, so a thread does not redraw each time the shell does.
 */
export function WaitingThreadsProvider({ items, children }: { items: Items; children: ReactNode }) {
  const order = waitingThreads(waitingEntries(items))
  const shared = useRef(order)
  if (!sameOrder(shared.current, order)) shared.current = order
  return <OrderCtx.Provider value={shared.current}>{children}</OrderCtx.Provider>
}

/**
 * The step from the thread on screen to the next thread that waits on the person, across hosts, in Needs you's order:
 * whether this one still waits, how many others do (and how many of those are chats), whether the next one is a chat,
 * and `go` to open it (null when nothing else waits).
 */
export function useNextWaiting(taskId: string | null | undefined): {
  waits: boolean
  others: number
  chats: number
  nextIsChat: boolean
  go: (() => void) | null
} {
  const order = useContext(OrderCtx)
  const { id: host } = useHost()
  const { select } = useHostSelection()
  const current = taskId ? { host, taskId } : null
  // Where the thread on screen was last listed, so once it is answered Next is the one that moved up into its place.
  const last = useRef<{ taskId: string; index: number } | null>(null)
  const at = current ? order.findIndex((entry) => entry.host === host && entry.taskId === taskId) : -1
  if (taskId && at >= 0) last.current = { taskId, index: at }
  const lastIndex = taskId && last.current?.taskId === taskId ? last.current.index : null
  const { waits, others, chats, next } = nextWaiting(order, current, lastIndex)
  return {
    waits,
    others,
    chats,
    nextIsChat: !!next?.chat,
    go: next ? () => select(next.host, { kind: 'task', taskId: next.taskId }) : null,
  }
}

/**
 * ⌘Enter's handler in a thread's message box: send, then open the next thread that waits on the person. None while
 * nothing else waits, so ⌘Enter just sends.
 */
export function sendThenNext<Context>(
  go: (() => void) | null,
  send: (context: Context) => unknown,
): ((context: Context) => Promise<void>) | undefined {
  if (!go) return undefined
  return async (context) => {
    await send(context)
    go()
  }
}

/**
 * In a thread's header, once the thread on screen no longer waits on the person and others do: open the next one,
 * saying how many wait.
 */
export function NextWaitingButton({ taskId }: { taskId: string }) {
  useLanguage()
  const { waits, others, chats, nextIsChat, go } = useNextWaiting(taskId)
  if (waits || !go) return null
  const label = nextWaitingPhrase(others, chats)
  const keys = { 0: formatKeys('mod+enter') }
  return (
    <Button
      variant="ghost"
      size="xs"
      round
      className="h-(--action-size) flex-none [-webkit-app-region:no-drag]"
      title={
        nextIsChat
          ? t('Open the next chat that needs you. {0} in the message box sends, then moves on.', keys)
          : t('Open the next thread that needs you. {0} in the message box sends, then moves on.', keys)
      }
      onClick={go}
    >
      {t(label.text, label.values)}
      <ArrowRight data-icon="inline-end" />
    </Button>
  )
}
