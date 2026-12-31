import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Platform } from 'react-native'
import { KeyboardController } from 'react-native-keyboard-controller'
import type { SharedValue } from 'react-native-reanimated'
import type { LegendListRef } from '@legendapp/list/react-native'

/**
 * How near the end, as a share of the view, a conversation still follows what arrives: a finger's nudge, so a reader a
 * few points short of the end, where a row's growth or the message box's new size left them, is still followed.
 */
export const FOLLOW_END_THRESHOLD = 0.02
/** How long the keyboard waits for the sent row; a message that adds none (one that waits in the queue) closes it then. */
const SENT_ROW_WAIT_MS = 150
/** The list follows again by then, also when the keys never report that they are gone (the box was tapped again). */
const CLOSE_LIMIT_MS = 1_000
/** At the end, the list goes there without motion for a new row, a row that grows, its footer and its own new size. */
const FOLLOW_END = {
  animated: false,
  on: { dataChange: true, itemLayout: true, footerLayout: true, layout: true },
}

/**
 * Sending keeps the end of the conversation right above the message box, on every frame until the reply comes.
 *
 * One thing moves the list at a time. At Send it goes to its end as it stands, over the open keys. The list then follows
 * the sent row by itself, as it follows any row at its end. Only once that is on screen does the keyboard close, and the
 * list goes down with it in the keyboard's own movement. Until the keys are gone the list follows nothing: it hears of
 * its smaller inset only after iOS has moved it, so a row of the turn that came in between would send it to the end over
 * the keys, and iOS leaves it there, with nothing above the box, until the reader scrolls. Then it goes to its end, with
 * all that came meanwhile, and follows again. Scrolling to where the end will be with the keys gone, while they are still
 * there, throws the conversation back up by their height, and scrolling again as things settle fights the list for the
 * same end.
 *
 * `sentRows` is the count of the list's rows of messages from the person, as the screen last drew them.
 */
export function useSendScroll(
  list: RefObject<LegendListRef | null>,
  end: {
    /** What the list keeps clear at its end with the keyboard away: the message box and the gap above it. */
    inset: SharedValue<number>
    keyboardHeight: number
    /** How much of the keyboard covers no part of the list (its `keyboardOffset`). */
    keyboardSlack: number
  },
  sentRows: RefObject<number>,
) {
  const awaiting = useRef<{ rows: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const frame = useRef<number>(undefined)
  const open = useRef(false)
  useLayoutEffect(() => {
    open.current = end.keyboardHeight > 0
  }, [end.keyboardHeight])
  const [closing, setClosing] = useState(false)
  const closeKeyboard = () => {
    clearTimeout(awaiting.current?.timer)
    awaiting.current = null
    if (!open.current) return
    // The list follows the row on the next frame, and a scroll of its own would cut the keyboard's movement short.
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => setClosing(true))
    })
  }
  const held = useRef(false)
  useLayoutEffect(() => {
    if (!closing) {
      if (held.current) void list.current?.scrollToEnd({ animated: false })
      held.current = false
      return
    }
    held.current = true
    let limit: ReturnType<typeof setTimeout> | undefined
    const closed = () => {
      clearTimeout(limit)
      setClosing(false)
    }
    // What the list had already set out to follow goes on screen first.
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => {
        limit = setTimeout(closed, CLOSE_LIMIT_MS)
        void KeyboardController.dismiss().then(closed, closed)
      })
    })
    return () => clearTimeout(limit)
  }, [closing, list])
  const toEnd = () => {
    clearTimeout(awaiting.current?.timer)
    awaiting.current = { rows: sentRows.current, timer: setTimeout(closeKeyboard, SENT_ROW_WAIT_MS) }
    void list.current?.scrollToEnd({ animated: false })
  }
  // After every commit: the screen counts its rows while it draws them.
  useLayoutEffect(() => {
    if (awaiting.current && sentRows.current > awaiting.current.rows) closeKeyboard()
  })
  useEffect(
    () => () => {
      clearTimeout(awaiting.current?.timer)
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    },
    [],
  )
  /**
   * The message box is about to get shorter by `by` points, as Send empties it: the end moves down with it at once. The
   * list hears of it here too. By itself it learns a new end a frame later, and would first follow the sent row to the
   * old one, leaving a strip of nothing above the box.
   */
  const boxShrinks = (by: number, least = 0) => {
    const next = Math.max(least, end.inset.get() - Math.max(0, by))
    end.inset.set(next)
    if (Platform.OS === 'web') return next
    const keys = open.current ? Math.max(0, end.keyboardHeight - end.keyboardSlack) : 0
    // `restBottom` is our patch's: the end with the keyboard away, for the space above a chat shorter than the screen.
    const insets = { bottom: next + keys, restBottom: next }
    list.current?.reportContentInset(insets)
    return next
  }
  return {
    toEnd,
    boxShrinks,
    /** The list's `maintainScrollAtEnd`. */
    follow: closing ? (false as const) : FOLLOW_END,
  }
}
