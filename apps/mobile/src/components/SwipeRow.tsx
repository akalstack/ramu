import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { Pressable } from 'react-native'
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
import { tap } from './ui'
import { ENTER_EASING, useReducedMotion } from './Motion'
import { EXIT_MS, project, rubberband, SETTLE_SPRING } from '../runtime/motionPhysics'
import { useSay } from '../i18n'
import { radius } from '../theme'

export type SwipeAction = {
  icon: ComponentType<{ size?: number; color?: string }>
  label: string
  color: string
  onPress: () => void
  /** The action takes the row out of this list (archive, done): a full swipe slides it away and closes the gap. */
  removes?: boolean
}

const BUTTON = 64
const GAP = 6
const INSET = 6

/**
 * Swipe left, as in Gmail: the row slides over rounded actions behind it. A short swipe settles open on them (up to
 * three) to tap; pulling well past them stretches the first action across the row, its icon riding at the edge, and
 * letting go runs it. An action that removes the row slides it off to the left and the rows below close the gap.
 */
export function SwipeRow({
  children,
  actions = [],
  background,
  fullSwipe = false,
}: {
  children: ReactNode
  actions?: SwipeAction[]
  background: string
  fullSwipe?: boolean
}) {
  const say = useSay()
  const reduced = useReducedMotion()
  const shown = actions.slice(0, 3)
  // The finger's offset: negative while the row is pulled left. On the UI thread, stretching action included, so the
  // row keeps up with the finger and settles smoothly while JavaScript is busy.
  const x = useSharedValue(0)
  const height = useSharedValue(0)
  const width = shown.length ? shown.length * BUTTON + (shown.length - 1) * GAP + INSET * 2 : 0
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const state = useRef({ width, open: false, rowWidth: 0, first: shown[0] })
  state.current.width = width
  state.current.first = shown[0]
  const settle = (to: 'open' | 'closed') => {
    const isOpen = to === 'open'
    if (isOpen !== state.current.open) tap()
    state.current.open = isOpen
    setOpen(isOpen)
    openNow.value = isOpen
    x.value = withSpring(isOpen ? -state.current.width : 0, SETTLE_SPRING)
  }
  const commit = (action: SwipeAction) => {
    tap()
    state.current.open = false
    setOpen(false)
    openNow.value = false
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
    if (!width && state.current.open) settle('closed')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [width] by design; the values it reads beyond these are current as of that run
  }, [width])
  // The gesture runs on the UI thread, so the row stays under the finger while JavaScript is busy, and lets go with
  // the finger's speed: a flick opens, closes or runs the full swipe by how fast it was, not only how far.
  const widthNow = useSharedValue(width)
  const rowWidth = useSharedValue(0)
  const openNow = useSharedValue(false)
  const canFull = useSharedValue(fullSwipe && !!shown[0])
  const start = useSharedValue(0)
  const armed = useSharedValue(false)
  useEffect(() => {
    widthNow.value = width
    canFull.value = fullSwipe && !!shown[0]
  })
  const settled = (to: 'open' | 'closed') => {
    const opened = to === 'open'
    if (opened !== state.current.open) tap()
    state.current.open = opened
    setOpen(opened)
  }
  const runFirst = () => {
    if (state.current.first) commit(state.current.first)
  }
  const pan = Gesture.Pan()
    .enabled(width > 0)
    .activeOffsetX([-10, 10])
    .failOffsetY([-12, 12])
    .onStart(() => {
      // Caught while it settles, the row stays under the finger from where it is instead of jumping to open or closed.
      cancelAnimation(x)
      start.value = x.value
      armed.value = false
    })
    .onUpdate((event) => {
      const next = start.value + event.translationX
      const w = widthNow.value
      if (canFull.value && next < -w) {
        // The row follows the finger toward the full swipe; a tap marks the point where letting go runs it.
        // Far enough that it cannot happen by accident: past the buttons, and about halfway across the row.
        const nowArmed = next < -Math.max(w + 48, rowWidth.value * 0.5)
        if (nowArmed !== armed.value) {
          armed.value = nowArmed
          scheduleOnRN(tap)
        }
        x.value = Math.max(next, -(rowWidth.value || 100000))
        return
      }
      armed.value = false
      // Past either end the row resists more the further it goes, instead of stopping dead.
      const span = rowWidth.value || 400
      x.value = next > 0 ? rubberband(next, span) : next < -w ? -w + rubberband(next + w, span) : next
    })
    .onEnd((event) => {
      const at = start.value + event.translationX
      const w = widthNow.value
      const speed = event.velocityX
      if (canFull.value && (at < -Math.max(w + 48, rowWidth.value * 0.5) || (at < -w && speed < -1200))) {
        scheduleOnRN(runFirst)
        return
      }
      // Where the flick was heading decides, so a quick short swipe opens and a slow drag back closes.
      const opened = at + project(speed) < -w / 2
      openNow.value = opened
      x.value = withSpring(opened ? -w : 0, { ...SETTLE_SPRING, velocity: speed })
      scheduleOnRN(settled, opened ? 'open' : 'closed')
    })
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
  const leavingStyle = useAnimatedStyle(() => (leaving ? { height: height.value } : {}), [leaving])

  return (
    <Reanimated.View
      style={[{ overflow: 'hidden' }, leavingStyle]}
      onLayout={(event) => {
        if (!leaving) height.value = event.nativeEvent.layout.height
      }}
    >
      {shown.length ? (
        <Reanimated.View
          pointerEvents={open ? 'box-none' : 'none'}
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
          }}
          style={[{ borderRadius: open || leaving ? radius.l : 0 }, rowStyle]}
        >
          {children}
          {open ? (
            <Pressable
              accessibilityLabel={say('Close actions')}
              onPress={() => settle('closed')}
              style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
            />
          ) : null}
        </Reanimated.View>
      </GestureDetector>
    </Reanimated.View>
  )
}
