import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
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
import { nextGoesTo } from '../workspace/threadFolds'
import { nextPillRoom } from '../views/agent/lib/composerInset'
import { useNextGivesWay } from './asksOnScreen'
import { showCardOnPage } from './cardsOnPage'
import { leadOnScreen, useConversationsOnScreen, type OnScreen } from './onScreen'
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

/** The window's one step to the next thread that waits, and the conversation it is shown over. */
interface NextStep {
  lead: OnScreen | null
  others: number
  next: WaitingThread | null
  go: (() => void) | null
}
const NextCtx = createContext<NextStep>({ lead: null, others: 0, next: null, go: null })

/**
 * The next thread that waits on the person, across hosts, in Needs you's order, and how many do. Every conversation on
 * screen is left out: the person already sees those. It goes on from the lead one, so all of them name the same thread.
 */
function useNextStep(order: readonly WaitingThread[], goRef: RefObject<() => void> | undefined): NextStep {
  const { select } = useHostSelection()
  const onScreen = useConversationsOnScreen()
  const lead = leadOnScreen(onScreen)
  const leadKey = lead ? `${lead.host}:${lead.taskId}` : null
  const rest = order.filter(
    ({ host, taskId }) =>
      `${host}:${taskId}` === leadKey || !onScreen.some((seen) => seen.host === host && seen.taskId === taskId),
  )
  // Where the lead one was last listed, so once it is answered Next is the one that moved up into its place.
  const last = useRef<{ key: string; index: number } | null>(null)
  const at = rest.findIndex(({ host, taskId }) => `${host}:${taskId}` === leadKey)
  if (leadKey && at >= 0) last.current = { key: leadKey, index: at }
  const { others, next } = nextWaiting(rest, lead, last.current?.key === leadKey ? last.current.index : null)
  const opened = useRef(select)
  useLayoutEffect(() => {
    opened.current = select
  })
  const step = useMemo(
    () => ({
      lead,
      others,
      next,
      go: next
        ? () => {
            const open = () => {
              nextGoesTo(`${next.host}:${next.taskId}`)
              opened.current(next.host, waitingDestination(next))
            }
            // Its question is answered on a card already in the window, without leaving the conversation.
            if (!showCardOnPage(next, open)) open()
          }
        : null,
    }),
    [lead, others, next],
  )
  useLayoutEffect(() => {
    if (goRef) goRef.current = () => step.go?.()
  }, [goRef, step])
  return step
}

/**
 * The threads waiting on the person, from the shell's one read of Needs you, for every thread's Next waiting. The value
 * changes only when the order does, so a thread does not redraw each time the shell does. `goRef` is the shortcut's way
 * to the same next thread as the window's Next shows.
 */
export function WaitingThreadsProvider({
  items,
  order: precomputed,
  goRef,
  children,
}: {
  items: Items
  goRef?: RefObject<() => void>
  order?: readonly WaitingThread[]
  children: ReactNode
}) {
  const order = precomputed ?? waitingOrderFromItems(items)
  const shared = useRef(order)
  if (!sameOrder(shared.current, order)) shared.current = order
  const step = useNextStep(shared.current, goRef)
  return (
    <OrderCtx.Provider value={shared.current}>
      <NextCtx.Provider value={step}>{children}</NextCtx.Provider>
    </OrderCtx.Provider>
  )
}

const NO_REASONS: readonly NeedsYouReason[] = []

/** Everything a thread needs from the person, as Needs you counts it; empty when it needs nothing. */
export const useThreadReasons = (host: string, taskId: string | null): readonly NeedsYouReason[] =>
  useContext(OrderCtx).find((entry) => entry.host === host && entry.taskId === taskId)?.reasons ?? NO_REASONS

/** Where Next lands in a waiting thread: at its most urgent reason, as **Open thread** on its Needs you row does. */
const waitingDestination = (thread: WaitingThread) => reasonDestination(thread.taskId, thread.reasons?.[0])

/** Goes to the next thread that waits on the person, the same one from every conversation; null when none does. */
export const useGoToNextWaiting = () => useContext(NextCtx).go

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
 * Floating pill just above the composer (right side) when a thread that is not on screen needs you: what comes next and
 * where, or only how many wait while the conversation is narrow. It is about the whole window, so of the conversations
 * on screen only the lead one draws it, and it gives way while a started thread's card already shows what it leads to or
 * something being answered is in view. Floats in the same
 * zero-height slot as ScrollToLatestButton so it never collides with trays, banners or the scroll-to-latest button, and
 * keeps room for itself after the last row (`nextPillRoom`).
 */
export function NextWaitingPill({ taskId }: { taskId: string }) {
  useLanguage()
  const { id: host } = useHost()
  const { lead, others, next, go } = useContext(NextCtx)
  const [overrides] = useShortcutOverrides()
  const givesWay = useNextGivesWay(next)
  if (givesWay || !go || !next || others <= 0 || lead?.taskId !== taskId || lead.host !== host) return null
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
      ref={nextPillRoom}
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
