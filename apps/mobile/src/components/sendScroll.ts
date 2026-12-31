import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Platform } from 'react-native'
import { runOnJS, runOnUI, type SharedValue } from 'react-native-reanimated'
import { useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'

/**
 * How near the end, as a share of the view, a conversation still follows what arrives: a finger's nudge, so a reader a
 * few points short of the end, where a row's growth or the message box's new size left them, is still followed.
 */
export const FOLLOW_END_THRESHOLD = 0.02
/** At the end, the list goes there without motion for a new row, a row that grows, its footer and its own new size. */
const FOLLOW_END = {
  animated: false,
  on: { dataChange: true, itemLayout: true, footerLayout: true, layout: true },
}

/** Calls `then` once JavaScript has heard all that the UI thread had to tell it until now. */
function afterUI(then: () => void) {
  runOnUI(() => {
    'worklet'
    runOnJS(then)()
  })()
}

/**
 * Sending takes the conversation to its end in one movement: down with the closing keyboard, never up first.
 *
 * With the keys open, only they move the list. They start to close at once, and on every frame the UI thread keeps the
 * end no higher than the message box, counting the rows that have come by then: the sent one, and the first of the
 * reply. A new row stands behind the box until the keys have made room for it, so it does not push the conversation up
 * before that goes down. The list itself follows nothing meanwhile (`follow`): it would go to where the end was with
 * the keys still there. Once they are gone it follows again, from its end.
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
) {
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef: list })
  const open = useRef(false)
  useLayoutEffect(() => {
    open.current = end.keyboardHeight > 0
  }, [end.keyboardHeight])
  const [closing, setClosing] = useState(false)
  const sends = useRef(0)
  const held = useRef(false)
  useLayoutEffect(() => {
    // The list has its `follow` back: what came last, or is taller than the keys were, comes into view.
    if (!closing && held.current) void list.current?.scrollToEnd({ animated: false })
    held.current = closing
  }, [closing, list])
  const toEnd = () => {
    if (!open.current) return void list.current?.scrollToEnd({ animated: false })
    const send = ++sends.current
    const closed = () => {
      if (send === sends.current) setClosing(false)
    }
    setClosing(true)
    // The shorter box may have the list on its way to its end already, with the next commit. That one brings the sent row
    // too, and the list would go up to it over the open keys.
    list.current?.cancelScroll()
    // `with-keys` is our patch's: the list goes to its end as it stands, then down with the keys instead of ahead of them.
    void scrollMessageToEnd({ animated: false, closeKeyboard: 'with-keys' }).then(() => afterUI(closed))
  }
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
    /** The list's `freeze`: set while a send closes the keyboard. */
    freeze,
  }
}
