import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Reanimated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { T, tap } from './ui'
import { ENTER_EASING, useReducedMotion } from './Motion'
import { EXIT_MS, SETTLE_SPRING, swipeArmed, swipeEnd, swipeOffset, type SwipeRoom } from '../runtime/motionPhysics'
import { BACK_EDGE, useRightSwipe } from '../runtime/useRightSwipe'
import { useSay } from '../i18n'
import { font, radius } from '../theme'

export type SwipeAction = {
  icon: ComponentType<{ size?: number; color?: string }>
  label: string
  color: string
  onPress: () => void
  /** The action takes the row out of this list (archive, done): a full swipe slides it away and closes the gap. */
  removes?: boolean
}

/** Which actions the row stands open on. */
type Side = 'closed' | 'trailing' | 'leading'

const BUTTON = 64
/** Wider than the others, since it says its word. */
const LEAD = 84
const GAP = 6
const INSET = 6

/**
 * Swipe left, as in Gmail: the row slides over rounded actions behind it. A short swipe settles open on them (up to
 * three) to tap; pulling well past them stretches the first action across the row, its icon riding at the edge, and
 * letting go runs it. An action that removes the row slides it off to the left and the rows below close the gap.
 * Swipe right does the same with the one `leading` action, except on a screen where that swipe goes back.
 */
export function SwipeRow({
  children,
  actions = [],
  leading,
  background,
  fullSwipe = false,
}: {
  children: ReactNode
  actions?: SwipeAction[]
  /** What a swipe to the right does: something that can be undone the same way, since a long swipe runs it at once. */
  leading?: SwipeAction
  background: string
  fullSwipe?: boolean
}) {
  const say = useSay()
  const reduced = useReducedMotion()
  const shown = actions.slice(0, 3)
  const rightSwipe = useRightSwipe()
  const lead = rightSwipe === 'back' ? undefined : leading
  // The finger's offset: negative while the row is pulled left, positive while it is pulled right. On the UI thread, stretching action included, so the
  // row keeps up with the finger and settles smoothly while JavaScript is busy.
  const x = useSharedValue(0)
  const height = useSharedValue(0)
  const width = shown.length ? shown.length * BUTTON + (shown.length - 1) * GAP + INSET * 2 : 0
  const leadWidth = lead ? LEAD + INSET * 2 : 0
  const [open, setOpen] = useState<Side>('closed')
  const [leaving, setLeaving] = useState(false)
  const state = useRef({ open: 'closed' as Side, rowWidth: 0, first: shown[0], lead })
  state.current.first = shown[0]
  state.current.lead = lead
  const close = () => {
    if (state.current.open !== 'closed') tap()
    state.current.open = 'closed'
    setOpen('closed')
    x.value = withSpring(0, SETTLE_SPRING)
  }
  /** `felt`: the finger already felt the tap that says letting go runs it. */
  const commit = (action: SwipeAction, felt = false) => {
    if (!felt) tap()
    state.current.open = 'closed'
    setOpen('closed')
    if (action === state.current.lead) {
      // The row is back in its place before the list moves it.
      const { onPress } = action
      x.value = withSpring(0, SETTLE_SPRING, () => scheduleOnRN(onPress))
      return
    }
    if (!action.removes) {
      x.value = withSpring(0, SETTLE_SPRING)
      action.onPress()
      return
    }
    // Off to the left, then the gap closes; the list drops the row once it has no height, so nothing jumps.
    setLeaving(true)
    const gone = () => {
      action.onPress()
      // The list normally drops the row now. If it stays (the host refused, or is offline), bring it back.
      restore.current = setTimeout(() => {
        setLeaving(false)
        x.value = 0
      }, 1500)
    }
    // Under Reduce Motion the row neither slides nor folds: the list drops it as soon as the action runs.
    if (reduced) {
      gone()
      return
    }
    x.value = withTiming(-(state.current.rowWidth || 400), { duration: EXIT_MS, easing: ENTER_EASING }, (finished) => {
      if (!finished) return
      height.value = withTiming(0, { duration: EXIT_MS, easing: ENTER_EASING }, (done) => {
        if (done) scheduleOnRN(gone)
      })
    })
  }
  const restore = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (restore.current) clearTimeout(restore.current)
    },
    [],
  )
  useEffect(() => {
    if (state.current.open === 'trailing' ? !width : state.current.open === 'leading' && !leadWidth) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on the widths by design; the values it reads beyond these are current as of that run
  }, [width, leadWidth])
  // The gesture runs on the UI thread, so the row stays under the finger while JavaScript is busy, and lets go with
  // the finger's speed: a flick opens, closes or runs the full swipe by how fast it was, not only how far.
  const rowWidth = useSharedValue(0)
  const room = useSharedValue<SwipeRoom>({ trailing: width, leading: leadWidth, row: 0, full: fullSwipe })
  const start = useSharedValue(0)
  const armed = useSharedValue(false)
  useEffect(() => {
    room.value = { trailing: width, leading: leadWidth, row: rowWidth.value, full: fullSwipe }
  })
  const settled = (to: Side) => {
    if (to !== state.current.open) tap()
    state.current.open = to
    setOpen(to)
  }
  const run = (side: 'trailing' | 'leading', felt: boolean) => {
    const action = side === 'leading' ? state.current.lead : state.current.first
    if (action) commit(action, felt)
  }
  const pan = Gesture.Pan()
    .enabled(width > 0 || leadWidth > 0)
    .failOffsetY([-12, 12])
    .hitSlop(rightSwipe === 'row-past-edge' ? { left: -BACK_EDGE } : 0)
    .onStart(() => {
      // Caught while it settles, the row stays under the finger from where it is instead of jumping to open or closed.
      cancelAnimation(x)
      start.value = x.value
      armed.value = false
    })
    .onUpdate((event) => {
      // The row follows the finger toward the full swipe; a tap marks the point where letting go runs it.
      const nowArmed = swipeArmed(start.value, event.translationX, room.value)
      if (nowArmed !== armed.value) {
        armed.value = nowArmed
        scheduleOnRN(tap)
      }
      x.value = swipeOffset(start.value, event.translationX, room.value)
    })
    .onEnd((event) => {
      const end = swipeEnd(start.value, event.translationX, event.velocityX, room.value)
      if (end === 'run-trailing' || end === 'run-leading') {
        scheduleOnRN(run, end === 'run-leading' ? 'leading' : 'trailing', armed.value)
        return
      }
      const to = end === 'trailing' ? -room.value.trailing : end === 'leading' ? room.value.leading : 0
      x.value = withSpring(to, { ...SETTLE_SPRING, velocity: event.velocityX })
      scheduleOnRN(settled, end)
    })
  // A closed row with nothing on its left leaves a swipe to the right to the screen, which may go back with it.
  if (leadWidth || open !== 'closed') pan.activeOffsetX([-10, 10])
  else pan.activeOffsetX(-10).failOffsetX(10)
  // The revealed width behind the row, and how far past the buttons the finger has pulled (0 until it does).
  const revealedStyle = useAnimatedStyle(
    () => ({ width: interpolate(x.value, [-10000, -INSET * 2, 0], [10000 - INSET * 2, 0, 0], Extrapolation.CLAMP) }),
    [],
  )
  // The first action, nearest the edge, grows with the pull; the others give it room and fade.
  const firstStyle = useAnimatedStyle(
    () => ({ width: BUTTON + interpolate(x.value, [-10000, -width, 0], [10000 - width, 0, 0], Extrapolation.CLAMP) }),
    [width],
  )
  const othersStyle = useAnimatedStyle(
    () => ({ opacity: interpolate(x.value, [-(width + 48), -width, 0], [0, 1, 1], Extrapolation.CLAMP) }),
    [width],
  )
  // At rest the row is see-through, so a list that overlaps rows by a pixel never paints over the next one's hairline;
  // it fills in only while it slides over its actions.
  const rowStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: x.value }], backgroundColor: x.value === 0 ? 'transparent' : background }),
    [background],
  )
  // The right swipe's one action grows with the pull.
  const leadStyle = useAnimatedStyle(
    () => ({ width: interpolate(x.value, [0, INSET * 2, 10000], [0, 0, 10000 - INSET * 2], Extrapolation.CLAMP) }),
    [],
  )
  const leavingStyle = useAnimatedStyle(() => (leaving ? { height: height.value } : {}), [leaving])

  return (
    <Reanimated.View
      style={[{ overflow: 'hidden' }, leavingStyle]}
      onLayout={(event) => {
        if (!leaving) height.value = event.nativeEvent.layout.height
      }}
    >
      {lead ? (
        <Reanimated.View
          pointerEvents={open === 'leading' ? 'box-none' : 'none'}
          accessibilityElementsHidden={open !== 'leading'}
          importantForAccessibility={open === 'leading' ? 'auto' : 'no-hide-descendants'}
          style={[{ position: 'absolute', top: INSET, bottom: INSET, left: INSET, overflow: 'hidden' }, leadStyle]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={lead.label}
            onPress={() => commit(lead)}
            style={({ pressed }) => ({
              flex: 1,
              borderRadius: radius.l,
              backgroundColor: lead.color,
              // Its icon and word ride at the edge the row is leaving, as the left swipe's icon does.
              alignItems: 'flex-end',
              justifyContent: 'center',
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View style={{ width: LEAD, alignItems: 'center', gap: 2, paddingHorizontal: 4 }}>
              <lead.icon size={18} color="#ffffff" />
              <T
                size={font.caption}
                weight="500"
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{ color: '#ffffff' }}
              >
                {lead.label}
              </T>
            </View>
          </Pressable>
        </Reanimated.View>
      ) : null}
      {shown.length ? (
        <Reanimated.View
          pointerEvents={open === 'trailing' ? 'box-none' : 'none'}
          style={[
            {
              position: 'absolute',
              top: INSET,
              bottom: INSET,
              right: INSET,
              flexDirection: 'row-reverse',
              gap: GAP,
              overflow: 'hidden',
            },
            revealedStyle,
          ]}
        >
          {shown.map((action, index) => (
            <Reanimated.View
              key={action.label}
              style={[{ width: BUTTON, flexShrink: index === 0 ? 0 : 1 }, index === 0 ? firstStyle : othersStyle]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={action.label}
                onPress={() => commit(action)}
                style={({ pressed }) => ({
                  flex: 1,
                  borderRadius: radius.l,
                  backgroundColor: action.color,
                  // The icon rides at the edge the row is leaving, as Gmail's does while its pill stretches.
                  alignItems: index === 0 ? 'flex-start' : 'center',
                  paddingLeft: index === 0 ? (BUTTON - 20) / 2 : 0,
                  justifyContent: 'center',
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <action.icon size={20} color="#ffffff" />
              </Pressable>
            </Reanimated.View>
          ))}
        </Reanimated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Reanimated.View
          onLayout={(event) => {
            state.current.rowWidth = event.nativeEvent.layout.width
            rowWidth.value = event.nativeEvent.layout.width
            room.value = { ...room.value, row: event.nativeEvent.layout.width }
          }}
          style={[{ borderRadius: open !== 'closed' || leaving ? radius.l : 0 }, rowStyle]}
        >
          {children}
          {open !== 'closed' ? (
            <Pressable
              accessibilityLabel={say('Close actions')}
              onPress={close}
              style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
            />
          ) : null}
        </Reanimated.View>
      </GestureDetector>
    </Reanimated.View>
  )
}
