import { useEffect, useRef, type RefObject } from 'react'
import { useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'

/**
 * How near the end, as a share of the view, a conversation still follows what arrives: a finger's nudge, so a reader a
 * few points short of the end, where a row's growth or the message box's new size left them, is still followed.
 */
export const FOLLOW_END_THRESHOLD = 0.02
/** How long a send waits for its own row to reach the list before it stops waiting. */
const SENT_ROW_WAIT_MS = 3_000
/** Time for the sent row, the smaller message box and the closing keyboard to settle before the last look. */
const SENT_ROW_SETTLE_MS = 250

/**
 * Sending brings the transcript's end into view and closes the keyboard as one step the list runs itself. It holds the
 * list's keyboard lift while the keys go down, so the list does not move once for the closing keyboard and again for the
 * new row and the smaller message box, which bounced the conversation up and down for up to a second after Send. The
 * list gets `freeze`.
 *
 * The scroll at Send reaches the end as it was then: the sent row is added after it, and the message box shrinks as it
 * clears. A reader who was a pixel off the end by then (a reply streaming, the box changing size) was no longer followed,
 * so the sent row could land below the screen. Whatever the scroll position, the send therefore scrolls to the end
 * again once its row is in the list (`sentRows`, the count of the list's rows of messages from the person, has grown
 * after a commit), on the next frame and once more after the layout settles.
 */
export function useSendScroll(
  list: RefObject<LegendListRef | null>,
  keyboardOpen: boolean,
  sentRows: RefObject<number>,
) {
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef: list })
  const awaiting = useRef<{ rows: number; until: number } | null>(null)
  const timers = useRef<{ frame?: number; settle?: ReturnType<typeof setTimeout> }>({})
  const toEnd = () => {
    awaiting.current = { rows: sentRows.current, until: Date.now() + SENT_ROW_WAIT_MS }
    // At once: a glide would head for the end as it was before the message was added.
    void scrollMessageToEnd({ animated: false, closeKeyboard: keyboardOpen })
  }
  // After every commit: the screen counts its rows while it draws them.
  useEffect(() => {
    const sent = awaiting.current
    if (!sent || sentRows.current <= sent.rows) return
    awaiting.current = null
    if (Date.now() > sent.until) return
    const again = () => void list.current?.scrollToEnd({ animated: false })
    if (timers.current.frame !== undefined) cancelAnimationFrame(timers.current.frame)
    if (timers.current.settle !== undefined) clearTimeout(timers.current.settle)
    timers.current = { frame: requestAnimationFrame(again), settle: setTimeout(again, SENT_ROW_SETTLE_MS) }
  })
  useEffect(
    () => () => {
      if (timers.current.frame !== undefined) cancelAnimationFrame(timers.current.frame)
      if (timers.current.settle !== undefined) clearTimeout(timers.current.settle)
    },
    [],
  )
  return { freeze, toEnd }
}
