import { useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { cardGoesOn } from '@ramu/shared/chat/agentErrorView'
import { byUrgency } from '@ramu/shared/needsYouOrder'
import type { NeedsYouReason } from '@ramu/shared/needsYouReasons'
import { clearView } from '../lib/clearView'
import { useThreadReasons } from './NextWaiting'

/** A request of the conversation on screen that waits on the person, and where its card is. */
export interface OpenCard {
  requestId: string
  /** An approval and the questions stand above the message box; any other card is in the transcript. */
  place: 'approval' | 'questions' | 'transcript'
}

const NONE: ReadonlySet<string> = new Set()

const boxOf = (view: HTMLElement, card: OpenCard) => {
  const id = CSS.escape(card.requestId)
  return view.querySelector<HTMLElement>(
    card.place === 'approval'
      ? `.approval-card[data-activity-request="${id}"]`
      : card.place === 'questions'
        ? '.question-dock'
        : `[data-question-request="${id}"]`,
  )
}

/** Whether the whole card shows, or as much of it as there is room for, with nothing floating over it. */
export function cardShows(card: { top: number; bottom: number }, room: { top: number; bottom: number }): boolean {
  const shown = Math.min(card.bottom, room.bottom) - Math.max(card.top, room.top)
  return shown > 0 && shown >= Math.min(card.bottom - card.top, room.bottom - room.top) - 2
}

/** The cards the person cannot see where they are now: scrolled away, not drawn, or cut off by a small window. */
function useHiddenCards(
  root: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
  cards: readonly OpenCard[],
  visible: boolean,
): ReadonlySet<string> {
  const [hidden, setHidden] = useState(NONE)
  const key = visible ? JSON.stringify(cards) : '[]'
  useLayoutEffect(() => {
    const view = root.current
    const open = JSON.parse(key) as OpenCard[]
    if (!view || !open.length) return setHidden(NONE)
    let frame = 0
    const measure = () => {
      frame = 0
      const next = open.flatMap((card) => {
        const box = boxOf(view, card)
        const list = card.place === 'transcript' ? scroller.current : null
        const room = list ? clearView(list) : view.getBoundingClientRect()
        return box && cardShows(box.getBoundingClientRect(), room) ? [] : [card.requestId]
      })
      setHidden((now) => (now.size === next.length && next.every((id) => now.has(id)) ? now : new Set(next)))
    }
    const soon = () => {
      frame ||= requestAnimationFrame(measure)
    }
    measure()
    view.addEventListener('scroll', soon, { capture: true, passive: true })
    const resized = new ResizeObserver(soon)
    resized.observe(view)
    // The transcript draws only the rows near the view, so a card comes and goes without a scroll of its own.
    const drawn = new MutationObserver(soon)
    drawn.observe(view, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      view.removeEventListener('scroll', soon, { capture: true })
      resized.disconnect()
      drawn.disconnect()
    }
  }, [key, root, scroller])
  return hidden
}

/** The reasons no card on screen already says. */
export function unsaidReasons(
  reasons: readonly NeedsYouReason[],
  view: {
    sessionId: string
    cards: readonly OpenCard[]
    hidden: ReadonlySet<string>
    /** Requests this conversation already shows as dealt with, which the thread list is about to learn. */
    settled: (requestId: string) => boolean
    /** The conversation is still being read, so what cards it has is not known yet. */
    loading: boolean
  },
): NeedsYouReason[] {
  return reasons.filter((reason) => {
    if (reason.kind === 'failure') return !cardGoesOn(reason.error)
    if (reason.kind !== 'request') return true
    const { request } = reason
    if (!request) return !view.loading && !view.cards.length
    // Another conversation of the thread asked, so its card is not here.
    if (request.sessionId !== view.sessionId) return true
    if (view.loading || view.settled(request.requestId)) return false
    return !view.cards.some((card) => card.requestId === request.requestId) || view.hidden.has(request.requestId)
  })
}

/** What the thread on screen needs from the person and no card in view says, most urgent first. */
export function useLineReasons({
  hostId,
  taskId,
  failed,
  root,
  scroller,
  visible,
  ...view
}: {
  hostId: string
  /** Null where no line belongs, such as a helper's own conversation. */
  taskId: string | null
  /** The thread's failure while it stands; seeing it takes it off the count, but the thread still says why it stopped. */
  failed: { sessionId: string; error?: string } | null
  root: RefObject<HTMLElement | null>
  scroller: RefObject<HTMLElement | null>
  visible: boolean
} & Omit<Parameters<typeof unsaidReasons>[1], 'hidden'>): NeedsYouReason[] {
  const counted = useThreadReasons(hostId, taskId)
  const hidden = useHiddenCards(root, scroller, view.cards, visible && !!taskId)
  const { sessionId: failedIn, error } = failed ?? {}
  const reasons = useMemo(() => {
    const others = counted.filter((reason) => reason.kind !== 'failure')
    return failedIn
      ? [{ kind: 'failure' as const, sessionId: failedIn, ...(error ? { error } : {}) }, ...others].sort(byUrgency)
      : others
  }, [counted, failedIn, error])
  return taskId ? unsaidReasons(reasons, { ...view, hidden }) : []
}
