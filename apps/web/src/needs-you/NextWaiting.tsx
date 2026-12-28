import { createContext, useContext, useRef, type ReactNode } from 'react'
import { isHostRow } from '@ramu/shared/needsYou'
import { nextReasonText, reasonDestination, rowReasons, type NeedsYouReason } from '@ramu/shared/needsYouReasons'
import {
  NEEDS_YOU_ORDER,
  nextWaiting,
  nextWaitingCompactPhrase,
  waitingThreads,
  type NeedsYouPlace,
  type WaitingThread,
} from '@ramu/shared/needsYouOrder'
import { isConversation } from '@ramu/shared/chat/conversations'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ArrowRight } from '@/icons'
import { formatKeys, NEXT_NEEDS_YOU_KEYS, useShortcutOverrides } from '../shortcutOverrides'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import type { useNeedsYouItems } from './useNeedsYouItems'

type Items = ReturnType<typeof useNeedsYouItems>

/** The threads Needs you's items are about, each with its place, wait time and title; host-only items are left out. */
function waitingEntries(items: Items): (WaitingThread & { place: NeedsYouPlace })[] {
  const titles = new Map(
    items.hosts.flatMap(({ id, data }) => (data?.tasks ?? []).map((task) => [`${id}:${task.id}`, task.title] as const)),
  )
  const rows = NEEDS_YOU_ORDER.flatMap((place) =>
    items.groups[place].flatMap((row) =>
      isHostRow(row)
        ? []
        : [
            {
              host: row.chat.computerId,
              taskId: row.chat.taskId,
              place,
              title: titles.get(`${row.chat.computerId}:${row.chat.taskId}`),
              waitingSince: row.chat.lastActiveAt,
              reasons: rowReasons(row),
            },
          ],
    ),
  )
  const notices = (place: NeedsYouPlace, list: Items['reminders']) =>
    list.flatMap(({ host, notice }) =>
      notice.taskId
        ? [
            {
              host,
              taskId: notice.taskId,
              place,
              title: titles.get(`${host}:${notice.taskId}`) ?? notice.title,
              waitingSince: notice.at,
              reasons: [{ kind: 'reminder' as const, notice }],
            },
          ]
        : [],
    )
  const chats = new Set(
    items.hosts.flatMap(({ id, data }) => (data?.tasks ?? []).filter(isConversation).map((task) => `${id}:${task.id}`)),
  )
  return [
    ...rows,
    ...items.held.map(({ host, held }) => ({
      host,
      taskId: held.taskId,
      place: 'held' as const,
      title: titles.get(`${host}:${held.taskId}`) ?? held.title,
      waitingSince: held.at,
      reasons: [{ kind: 'held' as const, held }],
    })),
    ...notices('reminders', items.reminders),
  ].map((entry) => ({ ...entry, chat: chats.has(`${entry.host}:${entry.taskId}`) }))
}

/** The waiting threads across hosts in Needs you order (oldest waiting first within each group). */
export function waitingOrderFromItems(items: Items): WaitingThread[] {
  return waitingThreads(waitingEntries(items))
}

const OrderCtx = createContext<readonly WaitingThread[]>([])

const sameOrder = (a: readonly WaitingThread[], b: readonly WaitingThread[]) =>
  a.length === b.length &&
  a.every(
    (entry, index) =>
      entry.host === b[index]?.host &&
      entry.taskId === b[index]?.taskId &&
      entry.chat === b[index]?.chat &&
      entry.title === b[index]?.title &&
      entry.waitingSince === b[index]?.waitingSince &&
      JSON.stringify(entry.reasons) === JSON.stringify(b[index]?.reasons),
  )

/**
 * The threads waiting on the person, from the shell's one read of Needs you, for every thread's Next waiting. The value
 * changes only when the order does, so a thread does not redraw each time the shell does.
 */
export function WaitingThreadsProvider({
  items,
  order: precomputed,
  children,
}: {
  items: Items
  order?: readonly WaitingThread[]
  children: ReactNode
}) {
  const order = precomputed ?? waitingOrderFromItems(items)
  const shared = useRef(order)
  if (!sameOrder(shared.current, order)) shared.current = order
  return <OrderCtx.Provider value={shared.current}>{children}</OrderCtx.Provider>
}

const NO_REASONS: readonly NeedsYouReason[] = []

/** Everything a thread needs from the person, as Needs you counts it; empty when it needs nothing. */
export const useThreadReasons = (host: string, taskId: string | null): readonly NeedsYouReason[] =>
  useContext(OrderCtx).find((entry) => entry.host === host && entry.taskId === taskId)?.reasons ?? NO_REASONS

/** Where Next lands in a waiting thread: at its most urgent reason, as **Open thread** on its Needs you row does. */
export const waitingDestination = (thread: WaitingThread) => reasonDestination(thread.taskId, thread.reasons?.[0])

/**
 * The step from the thread on screen to the next thread that waits on the person, across hosts, in Needs you's order:
 * whether this one still waits, how many others do (and how many of those are chats), the next waiting thread, and
 * `go` to open it (null when nothing else waits).
 */
export function useNextWaiting(taskId: string | null | undefined): {
  waits: boolean
  others: number
  chats: number
  nextIsChat: boolean
  next: WaitingThread | null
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
    next,
    go: next ? () => select(next.host, waitingDestination(next)) : null,
  }
}

/**
 * Composer handler: send, then open the next thread that waits on the person. None while nothing else waits.
 */
export function sendThenNext<Message extends unknown[]>(
  go: (() => void) | null,
  send: (...message: Message) => unknown,
): ((...message: Message) => Promise<void>) | undefined {
  if (!go) return undefined
  return async (...message) => {
    await send(...message)
    go()
  }
}

/**
 * Floating pill just above the composer (right side) when at least one other thread needs you: what comes next and where,
 * or only how many wait while the conversation is narrow. Floats in the same
 * zero-height slot as ScrollToLatestButton so showing or hiding it never shifts layout or collides with trays, banners
 * or the scroll-to-latest button.
 */
export function NextWaitingPill({ taskId }: { taskId: string }) {
  useLanguage()
  const { others, next, go } = useNextWaiting(taskId)
  const [overrides] = useShortcutOverrides()
  if (!go || !next || others <= 0) return null
  const short = nextWaitingCompactPhrase(others)
  const count = t(short.text, short.values)
  const reason = next.reasons?.[0]
  // What comes next, once its thread has a name to say it with.
  const what = !next.title ? null : reason ? nextReasonText(reason, next.title, t) : t('Next: {0}', { 0: next.title })
  const keys = 'task.nextNeedsYou' in overrides ? overrides['task.nextNeedsYou'] : NEXT_NEEDS_YOU_KEYS
  const formattedKeys = keys ? formatKeys(keys) : null
  const tooltip = [what ?? t('Go to next thread that needs you'), formattedKeys && `(${formattedKeys})`]
    .filter(Boolean)
    .join(' ')
  return (
    <Button
      variant="secondary"
      size="xs"
      round
      data-next-waiting=""
      title={tooltip}
      aria-label={what ? `${count} — ${what}` : count}
      onClick={(event) => {
        event.currentTarget.blur()
        go()
      }}
      className="pointer-events-auto absolute inset-e-0 bottom-2 h-[30px] max-w-[min(100%,360px)] [[data-scroll-to-latest-slot]:has([data-active='true'])_&]:max-w-[calc(50%-23px)] gap-1.5 rounded-full border border-(--line-2) px-2.5 text-caption font-medium [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] text-foreground [&:hover:not(:disabled)]:[background:linear-gradient(var(--hover),var(--hover)),var(--float-bg)] hover:text-foreground active:translate-y-0 transition-[opacity,translate,scale] duration-(--spring-duration) ease-(--spring) starting:translate-y-2 starting:scale-95 starting:opacity-0"
    >
      <span className="size-1.5 flex-none rounded-full bg-need" aria-hidden="true" />
      {what && <span className="hidden min-w-0 truncate @min-[560px]/next:inline">{what}</span>}
      <span className={cn('min-w-0 truncate tabular-nums', what && '@min-[560px]/next:hidden')}>{count}</span>
      <ArrowRight size={13} className="flex-none text-muted-foreground" aria-hidden="true" />
    </Button>
  )
}
