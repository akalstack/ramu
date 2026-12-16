import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Reanimated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useGlobalSearchParams, useRouter } from 'expo-router'
import { Bell, X } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { isThreadViewed } from '../runtime/threadViewing'
import { Glass } from './Glass'
import { T, tap } from './ui'
import { ENTER_EASING, useReducedMotion } from './Motion'
import { EXIT_MS, flickPasses, motionMs, RELEASE_SPRING, rubberband, SETTLE_SPRING } from '../runtime/motionPhysics'
import { useSay } from '../i18n'
import { MOTION } from '@ramu/shared/tokens'

// How long a notice stays: long enough to read, longer when the agent is waiting on the user.
const SHOW_MS = 5000
const SHOW_MS_INPUT = 9000
/** How far up a slow drag must take the notice before letting go puts it away; a flick needs less. */
const SWIPE_AWAY = 40
/** The navigation bar's height: the notice drops in under it, so the screen's title and back button stay in reach. */
const NAV_BAR = 44
/** The ✕: a circle, reaching the 44pt touch target with slop. */
const CLOSE = 32

/**
 * The in-app notification, shown over every screen like the desktop's update toast. It slides in under the navigation
 * bar, leaves by itself after a few seconds or with a swipe up, and is skipped when you are already looking at that
 * chat. Its two lines take the banner corner and its ✕ is a circle.
 */
export function NoticeBanner() {
  const say = useSay()
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const store = useStore()
  const { id: openChat } = useGlobalSearchParams<{ id?: string }>()
  const [toasted, setToasted] = useState<Set<string>>(new Set())
  const keyOf = (n: (typeof store.notifications)[number]) => `${n.computerId}:${n.chatId}:${n.body}`
  // Each notice pops up once; if it isn't acted on it waits in the activity tray instead of disappearing.
  const notice = store.notifications.find((n) => !toasted.has(keyOf(n)))
  const [shown, setShown] = useState<typeof notice>()
  const slide = useSharedValue(0)
  // The finger's pull, apart from the entrance: up is away, down resists.
  const swipe = useSharedValue(0)
  const swipeFrom = useSharedValue(0)
  const reduced = useReducedMotion()
  // Under Reduce Motion the notice only fades; otherwise it also drops in from above. A drag always follows the finger.
  const slideStyle = useAnimatedStyle(() => ({
    opacity: slide.value,
    transform: [{ translateY: (reduced ? 0 : interpolate(slide.value, [0, 1], [-24, 0])) + swipe.value }],
  }))
  // In front already: the thread on screen, or one viewed elsewhere in the app.
  const noticeSession = notice && store.chats.find((chat) => chat.id === notice.chatId)?.sessionId
  const viewing = Boolean(
    notice && (openChat === notice.chatId || (noticeSession && isThreadViewed(notice.computerId, noticeSession))),
  )
  const key = notice ? keyOf(notice) : ''
  const park = () => setToasted((old) => new Set(old).add(key))
  const parkLatest = useRef(park)
  parkLatest.current = park
  // It came down from the top, so a swipe up puts it away to the activity tray, as a flick does on iOS.
  const swipeAway = useMemo(() => {
    const putAway = () => parkLatest.current()
    return Gesture.Pan()
      .activeOffsetY([-10, 10])
      .failOffsetX([-24, 24])
      .onStart(() => {
        cancelAnimation(swipe)
        swipeFrom.value = swipe.value
      })
      .onUpdate((event) => {
        const next = swipeFrom.value + event.translationY
        swipe.value = next <= 0 ? next : rubberband(next, 80)
      })
      .onEnd((event) => {
        if (flickPasses(-swipe.value, -event.velocityY, SWIPE_AWAY)) {
          swipe.value = withSpring(-160, { ...SETTLE_SPRING, velocity: event.velocityY })
          scheduleOnRN(putAway)
        } else swipe.value = withSpring(0, { ...RELEASE_SPRING, velocity: event.velocityY })
      })
  }, [swipe, swipeFrom])

  // Already in that chat: the transcript shows it, so drop the notice instead of covering the screen.
  useEffect(() => {
    if (notice && viewing) store.dismissNotification(store.notifications.indexOf(notice))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [key, viewing] by design; the values it reads beyond these are current as of that run
  }, [key, viewing])
  useEffect(() => {
    if (!notice || viewing) {
      slide.value = withTiming(0, { duration: motionMs(EXIT_MS, reduced), easing: ENTER_EASING }, (finished) => {
        if (finished) scheduleOnRN(setShown, undefined)
      })
      return
    }
    setShown(notice)
    cancelAnimation(swipe)
    swipe.value = 0
    slide.value = 0
    slide.value = withTiming(1, { duration: motionMs(MOTION.enterMs, reduced), easing: ENTER_EASING })
    const timer = setTimeout(park, notice.body === 'Needs your input' ? SHOW_MS_INPUT : SHOW_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [key, viewing] by design; the values it reads beyond these are current as of that run
  }, [key, viewing])

  if (!shown) return null
  const open = () => {
    tap()
    store.select(shown.computerId)
    store.acknowledge(shown.chatId)
    store.dismissNotification(store.notifications.findIndex((n) => keyOf(n) === keyOf(shown)))
    router.push({ pathname: '/chat/[id]', params: { id: shown.chatId } })
  }
  const computer = store.computers.find((pc) => pc.id === shown.computerId)?.name
  return (
    <GestureDetector gesture={swipeAway}>
      <Reanimated.View
        pointerEvents="box-none"
        style={[
          { position: 'absolute', zIndex: 100, top: insets.top + NAV_BAR + space.xs, left: space.m, right: space.m },
          slideStyle,
        ]}
      >
        <Glass floating radius={radius.m}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              paddingLeft: space.l,
              paddingRight: space.s,
              paddingVertical: space.s,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${shown.title}. ${say(shown.body)}`}
              onPress={open}
              style={({ pressed }) => ({
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.m,
                paddingVertical: space.s,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Bell size={16} color={c.accent} />
              <View style={{ flex: 1, gap: 1 }}>
                <T size={font.rowTitle} weight="600" numberOfLines={1}>
                  {shown.title}
                </T>
                <T size={font.rowSecondary} tone="text2" numberOfLines={1}>
                  {computer ? `${computer} · ${say(shown.body)}` : say(shown.body)}
                </T>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={say('Move to activity')}
              hitSlop={(44 - CLOSE) / 2}
              onPress={park}
              style={({ pressed }) => ({
                width: CLOSE,
                height: CLOSE,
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
  )
}
