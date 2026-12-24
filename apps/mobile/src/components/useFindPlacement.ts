import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from 'react'
import type { View } from 'react-native'
import type { LegendListRef } from '@legendapp/list/react-native'
import { placeShift } from '../runtime/findPlace'
import { space } from '../theme'
import type { ReportFind } from './FindTarget'

/** How long a jump keeps correcting itself, as rows are measured, folds open and the keyboard moves. */
const SETTLE_MS = 1500
/** How long a scroll of ours takes, before the match is measured again. */
const MOVING_MS = 350
/** A row already drawn has reported its match by now; one that has not is scrolled to by its place in the list. */
const UNDRAWN_MS = 150

/**
 * Keeps a find's current match in clear view between the find bar and whatever covers the list's end. The rows say
 * where the match is (`report`); this scrolls only when it is not already seen, and never after the reader has
 * scrolled away themselves.
 */
export function useFindPlacement({
  list,
  barHeight,
  covered,
  animated,
}: {
  list: RefObject<LegendListRef | null>
  barHeight: RefObject<number>
  /** How much of the list's end the message box and the keyboard cover. */
  covered: () => number
  animated: boolean
}) {
  const [tick, setTick] = useState(0)
  const state = useRef({ from: 0, until: 0, dragged: false, reported: false })
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const latest = useRef({ covered, animated })
  useLayoutEffect(() => {
    latest.current = { covered, animated }
  })
  const later = useCallback((ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      run()
    }, ms)
    timers.current.add(timer)
  }, [])
  const stop = useCallback(() => {
    timers.current.forEach(clearTimeout)
    timers.current.clear()
    state.current.until = 0
  }, [])
  useEffect(() => stop, [stop])
  const again = useCallback((ms: number) => later(ms, () => setTick((n) => n + 1)), [later])
  const report = useCallback<ReportFind>(
    (line) => {
      state.current.reported = true
      const box = list.current?.getNativeScrollRef() as ComponentRef<typeof View> | null | undefined
      box?.measureInWindow((_x, top, _width, height) => {
        const now = Date.now()
        const at = state.current
        if (at.dragged || now < at.from || now > at.until || !list.current) return
        const shift = placeShift(line, {
          top: top + space.s + barHeight.current + space.s,
          bottom: top + height - latest.current.covered(),
        })
        if (!shift) return
        at.from = now + MOVING_MS
        void list.current.scrollToOffset({
          offset: list.current.getState().scroll + shift,
          animated: latest.current.animated,
        })
        again(MOVING_MS + 10)
      })
    },
    [list, barHeight, again],
  )
  /**
   * A new match to show, after `delay` (so typing does not move the list on every letter); `toRow` brings a row that is
   * not drawn yet to the list.
   */
  const jump = useCallback(
    (delay: number, toRow: () => void) => {
      stop()
      const from = Date.now() + delay
      state.current = { from, until: from + SETTLE_MS, dragged: false, reported: false }
      if (delay) again(delay + 10)
      later(delay + UNDRAWN_MS, () => {
        if (state.current.reported) return
        state.current.from = Date.now() + MOVING_MS
        toRow()
        again(MOVING_MS + 10)
      })
    },
    [stop, again, later],
  )
  /** What covers the list changed (the keyboard, the message box): the match is looked at again. */
  const moved = useCallback(() => {
    if (state.current.dragged) return
    state.current.until = Math.max(state.current.until, Date.now() + SETTLE_MS)
    again(50)
  }, [again])
  const drag = useCallback(() => {
    state.current.dragged = true
  }, [])
  return useMemo(() => ({ tick, report, jump, moved, drag, stop }), [tick, report, jump, moved, drag, stop])
}
