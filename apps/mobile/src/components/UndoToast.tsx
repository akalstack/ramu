import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Check, CircleAlert, X } from '../icons'
import { Keyboard, Platform, Pressable, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Reanimated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { MOTION } from '@ramu/shared/tokens'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { font, radius, space, useTheme } from '../theme'
import { useSay, useT, type Strings } from '../i18n'
import { plainErrorText } from '../runtime/plainError'
import { ERROR_TOAST_MS, TOAST_MS, currentToast, dismissToast, subscribeToast } from '../runtime/toast'
import { Glass } from './Glass'
import { ENTER_EASING, useReducedMotion } from './Motion'
import { T, tap } from './ui'
import { EXIT_MS, flickPasses, motionMs, RELEASE_SPRING, rubberband, SETTLE_SPRING } from '../runtime/motionPhysics'

/** How far it rises into place, and how far down a slow drag must take it before letting go dismisses it. */
const RISE = 16
const SWIPE_AWAY = 32
/** The ✕: a circle, reaching the 44pt touch target with slop. */
const CLOSE = 32

/** How far the keyboard reaches up the screen, so a message near the bottom can sit above it. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (event) =>
      setHeight(event.endCoordinates.height),
    )
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setHeight(0),
    )
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return height
}

/** A phone with a home button has no room below its tab bar, which still reaches this far up. */
const ABOVE_TAB_BAR = 92

/**
 * The answer to something you did, where your thumb is, as the desktop shows it in one corner: "Marked done · Undo",
 * "Saved", or what failed. Every kind sits near the bottom, above the keyboard when it is open, and can be closed; an
 * error carries its mark and stays longer. News from agents comes from the top instead (`NoticeBanner`). It rises in
 * and sinks away the way it came, and a swipe down dismisses it.
 */
export function UndoToast() {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const insets = useSafeAreaInsets()
  const toast = useSyncExternalStore(subscribeToast, currentToast)
  const id = toast?.id
  useEffect(() => {
    if (id === undefined) return
    const timer = setTimeout(() => dismissToast(id), toast?.error ? ERROR_TOAST_MS : TOAST_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per toast; its kind is fixed for its id
  }, [id])
  const keyboard = useKeyboardHeight()
  const reduced = useReducedMotion()
  // The toast on screen: it stays while it sinks away after the store has dropped it.
  const [shown, setShown] = useState(toast)
  const [lines, setLines] = useState(1)
  const progress = useSharedValue(toast ? 1 : 0)
  const swipe = useSharedValue(0)
  const swipeFrom = useSharedValue(0)
  useEffect(() => {
    if (toast) {
      // A new toast over one still showing swaps its words in place; only one arriving from nothing rises.
      setShown(toast)
      cancelAnimation(swipe)
      swipe.value = 0
      progress.value = withTiming(1, { duration: motionMs(MOTION.enterMs, reduced), easing: ENTER_EASING })
      return
    }
    progress.value = withTiming(0, { duration: motionMs(EXIT_MS, reduced), easing: ENTER_EASING }, (finished) => {
      if (finished) scheduleOnRN(setShown, null)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per toast; its contents are fixed for its id
  }, [id])
  const swipeAway = useMemo(() => {
    const dismissShown = () => {
      const current = currentToast()
      if (current) dismissToast(current.id)
    }
    return Gesture.Pan()
      .activeOffsetY([-10, 10])
      .failOffsetX([-24, 24])
      .onStart(() => {
        cancelAnimation(swipe)
        swipeFrom.value = swipe.value
      })
      .onUpdate((event) => {
        const next = swipeFrom.value + event.translationY
        swipe.value = next >= 0 ? next : rubberband(next, 60)
      })
      .onEnd((event) => {
        if (flickPasses(swipe.value, event.velocityY, SWIPE_AWAY)) {
          swipe.value = withSpring(120, { ...SETTLE_SPRING, velocity: event.velocityY })
          scheduleOnRN(dismissShown)
        } else swipe.value = withSpring(0, { ...RELEASE_SPRING, velocity: event.velocityY })
      })
  }, [swipe, swipeFrom])
  // Under Reduce Motion it only fades in and out; a drag still follows the finger.
  const motion = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (reduced ? 0 : (1 - progress.value) * RISE) + swipe.value }],
  }))
  const item = toast ?? shown
  if (!item) return null
  // One line is a capsule; a message that wraps takes the banner corner, so its text never runs into a round end.
  const corner = lines > 1 ? radius.banner : radius.control
  // A copy key, or text that is already written (an error from the host).
  const word = (key: string) => (t[key as keyof Strings] as string | undefined) ?? key
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        zIndex: 100,
        left: space.m,
        right: space.m,
        bottom: keyboard ? keyboard + space.s : Math.max(insets.bottom + 72, ABOVE_TAB_BAR),
      }}
    >
      <GestureDetector gesture={swipeAway}>
        {/* Leaving, it no longer takes touches: a tap meant for what is under it goes through. */}
        <Reanimated.View pointerEvents={toast ? 'auto' : 'none'} style={motion}>
          <Glass floating radius={corner}>
            <View
              accessibilityLiveRegion="polite"
              style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.l, paddingRight: space.s }}
            >
              {item.error ? (
                <CircleAlert size={16} color={c.bad} style={{ marginRight: space.s }} />
              ) : item.success ? (
                <Check size={16} color={c.ok} style={{ marginRight: space.s }} />
              ) : null}
              <T
                size={font.control}
                weight="500"
                numberOfLines={item.error ? 3 : undefined}
                onTextLayout={(event) => setLines(event.nativeEvent.lines.length)}
                style={{ flex: 1, paddingVertical: space.m }}
              >
                {item.error ? plainErrorText(word(item.message), say) : word(item.message)}
              </T>
              {item.action ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    tap()
                    const { run } = item.action!
                    dismissToast(item.id)
                    run()
                  }}
                  style={({ pressed }) => ({
                    height: 40,
                    paddingHorizontal: space.m,
                    justifyContent: 'center',
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <T size={font.control} weight="600" tone="accent">
                    {word(item.action.label)}
                  </T>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={word('dismiss')}
                hitSlop={(44 - CLOSE) / 2}
                onPress={() => dismissToast(item.id)}
                style={({ pressed }) => ({
                  height: CLOSE,
                  width: CLOSE,
                  marginVertical: (40 - CLOSE) / 2,
                  borderRadius: radius.control,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: pressed ? c.pressed : 'transparent',
                })}
              >
                <X size={15} color={c.text2} />
              </Pressable>
            </View>
          </Glass>
        </Reanimated.View>
      </GestureDetector>
    </View>
  )
}
