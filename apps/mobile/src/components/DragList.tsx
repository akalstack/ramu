import { useEffect, useRef, useState, type RefObject } from 'react'
import { View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { movedTo } from '@ramu/shared/chat/threadOrder'
import { useSay } from '../i18n'
import { GripVertical } from '../icons'
import { TOUCH_TARGET, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'

const DRAG_ROW_HEIGHT = TOUCH_TARGET + space.s
/** How long a finger rests on a title before it lifts the row, so a swipe over the titles still scrolls. */
const HOLD_MS = 250

/** The scroll view a list sits in, so a drag near its top or bottom can bring the rest into reach. */
export interface DragScroller {
  /** How far it is scrolled now. */
  offset: () => number
  /** Scrolls by `dy` when `screenY` is near an edge it can still scroll past. */
  scrollBy: (dy: number) => void
  /** -1 near its top edge, 1 near its bottom, 0 elsewhere. */
  edge: (screenY: number) => -1 | 0 | 1
  /** Held still while a row is dragged. */
  lock: (locked: boolean) => void
}

/** Where a row dragged `dy` from place `from` lands in a list of `count`. */
const dropPlace = (from: number, dy: number, count: number) =>
  Math.max(0, Math.min(count - 1, from + Math.round(dy / DRAG_ROW_HEIGHT)))

/**
 * Rows the person drags into their own order, by the handle at once or by the title after a short hold. VoiceOver moves
 * them with the handle's Move up and Move down actions.
 */
export function DragList({
  items,
  onMove,
  scroller,
}: {
  items: readonly { id: string; title: string }[]
  onMove: (from: string, to: string) => void
  scroller: RefObject<DragScroller>
}) {
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null)
  const held = useRef({ by: '', from: 0, start: 0, translation: 0, screenY: 0 })
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  useEffect(() => () => clearInterval(timer.current), [])
  const moved = () => held.current.translation + scroller.current.offset() - held.current.start
  const follow = () => setDrag({ from: held.current.from, dy: moved() })
  const stop = () => {
    clearInterval(timer.current)
    held.current.by = ''
    scroller.current.lock(false)
    setDrag(null)
  }
  // One drag at a time: a second finger, or a hold that gave way to a scroll, leaves the row in hand alone.
  const gesture = (from: number, by: string) =>
    Gesture.Pan()
      .runOnJS(true)
      .onStart(() => {
        if (held.current.by) return
        tap()
        held.current = { by, from, start: scroller.current.offset(), translation: 0, screenY: 0 }
        scroller.current.lock(true)
        setDrag({ from, dy: 0 })
        // A finger resting at an edge keeps the list scrolling under it.
        timer.current = setInterval(() => {
          const edge = held.current.screenY ? scroller.current.edge(held.current.screenY) : 0
          if (!edge) return
          scroller.current.scrollBy(edge * 12)
          follow()
        }, 32)
      })
      .onUpdate((event) => {
        if (held.current.by !== by) return
        held.current.translation = event.translationY
        held.current.screenY = event.absoluteY
        follow()
      })
      .onEnd(() => {
        if (held.current.by !== by) return
        const to = dropPlace(from, moved(), items.length)
        if (to !== from) onMove(items[from]!.id, items[to]!.id)
      })
      .onFinalize(() => {
        if (held.current.by === by) stop()
      })
  const target = drag ? dropPlace(drag.from, drag.dy, items.length) : 0
  return (
    <View>
      {items.map((item, index) => {
        const offset = !drag
          ? 0
          : index === drag.from
            ? drag.dy
            : index > drag.from && index <= target
              ? -DRAG_ROW_HEIGHT
              : index < drag.from && index >= target
                ? DRAG_ROW_HEIGHT
                : 0
        return (
          <DragRow
            key={item.id}
            title={item.title}
            offset={offset}
            lifted={drag?.from === index}
            handle={gesture(index, `handle:${item.id}`)}
            hold={gesture(index, `title:${item.id}`).activateAfterLongPress(HOLD_MS)}
            onUp={index > 0 ? () => onMove(item.id, items[index - 1]!.id) : undefined}
            onDown={index < items.length - 1 ? () => onMove(item.id, items[index + 1]!.id) : undefined}
          />
        )
      })}
    </View>
  )
}

function DragRow({
  title,
  offset,
  lifted,
  handle,
  hold,
  onUp,
  onDown,
}: {
  title: string
  offset: number
  lifted: boolean
  handle: ReturnType<typeof Gesture.Pan>
  hold: ReturnType<typeof Gesture.Pan>
  onUp?: () => void
  onDown?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View
      style={{
        height: DRAG_ROW_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        // The grip's own glyph then starts near the section label above it.
        paddingLeft: space.xs,
        paddingRight: space.l,
        borderRadius: radius.m,
        backgroundColor: lifted ? c.raised2 : c.window,
        transform: [{ translateY: offset }],
        zIndex: lifted ? 1 : 0,
        elevation: lifted ? 4 : 0,
      }}
    >
      <GestureDetector gesture={handle}>
        <View
          collapsable={false}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={say('Move {0}', { 0: title })}
          accessibilityActions={[
            { name: 'increment', label: say('Move up') },
            { name: 'decrement', label: say('Move down') },
          ]}
          onAccessibilityAction={(event) => (event.nativeEvent.actionName === 'increment' ? onUp?.() : onDown?.())}
          style={{
            width: TOUCH_TARGET,
            height: DRAG_ROW_HEIGHT,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <GripVertical size={18} color={c.text2} />
        </View>
      </GestureDetector>
      <GestureDetector gesture={hold}>
        <View collapsable={false} style={{ flex: 1, height: DRAG_ROW_HEIGHT, justifyContent: 'center' }}>
          <T numberOfLines={1}>{title}</T>
        </View>
      </GestureDetector>
    </View>
  )
}

/** `items` after a drop, for a list that shows the new order before the host confirms it. */
export const dropped = <T extends { id: string }>(items: readonly T[], from: string, to: string): T[] => {
  const byId = new Map(items.map((item) => [item.id, item]))
  return movedTo(
    items.map((item) => item.id),
    from,
    to,
  ).map((id) => byId.get(id)!)
}
