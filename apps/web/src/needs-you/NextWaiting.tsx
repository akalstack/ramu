import { createContext, useContext, useRef, type ReactNode } from 'react'
import { isHostRow } from '@ramu/shared/needsYou'
import {
  NEEDS_YOU_ORDER,
  nextWaiting,
  waitingThreads,
  type NeedsYouPlace,
  type WaitingThread,
} from '@ramu/shared/needsYouOrder'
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
  const notices = (place: NeedsYouPlace, list: Items['incidents']) =>
    list.flatMap(({ host, notice }) => (notice.taskId ? [{ host, taskId: notice.taskId, place }] : []))
  return [
    ...rows,
    ...items.held.map(({ host, held }) => ({ host, taskId: held.taskId, place: 'held' as const })),
    ...notices('incidents', items.incidents),
    ...notices('reminders', items.reminders),
    ...items.model.quiet.flatMap(({ computerId, item }) =>
      item.taskId ? [{ host: computerId, taskId: item.taskId, place: 'quiet' as const }] : [],
    ),
  ]
}

const OrderCtx = createContext<readonly WaitingThread[]>([])

const sameOrder = (a: readonly WaitingThread[], b: readonly WaitingThread[]) =>
  a.length === b.length && a.every((entry, index) => entry.host === b[index]?.host && entry.taskId === b[index]?.taskId)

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
 * whether this one still waits, how many others do, and `go` to open the next one (null when nothing else waits).
 */
export function useNextWaiting(taskId: string | null | undefined): {
  waits: boolean
  others: number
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
  const { waits, others, next } = nextWaiting(order, current, lastIndex)
  return { waits, others, go: next ? () => select(next.host, { kind: 'task', taskId: next.taskId }) : null }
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

/** What the header's next step says: that it opens a thread waiting on the person, and how many wait. */
export const nextWaitingLabel = (others: number) =>
  others === 1 ? t('Next: 1 thread needs you') : t('Next: {0} threads need you', { 0: others })

/**
 * In a thread's header, once the thread on screen no longer waits on the person and others do: open the next one,
 * saying how many wait.
 */
export function NextWaitingButton({ taskId }: { taskId: string }) {
  useLanguage()
  const { waits, others, go } = useNextWaiting(taskId)
  if (waits || !go) return null
  return (
    <Button
      variant="ghost"
      size="xs"
      className="flex-none [-webkit-app-region:no-drag]"
      title={t('Open the next thread that needs you. {0} in the message box sends, then moves on.', {
        0: formatKeys('mod+enter'),
      })}
      onClick={go}
    >
      {nextWaitingLabel(others)}
      <ArrowRight data-icon="inline-end" />
    </Button>
  )
}
