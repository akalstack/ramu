import { CHAT_MOTION, SENT_MOTION, TOOL_MOTION } from '@ramu/shared/chat/presentation'
import { MOTION, PULSE } from '@ramu/shared/tokens'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import {
  AccessibilityInfo,
  LayoutAnimation,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import Reanimated, {
  cancelAnimation,
  Easing as ReEasing,
  Extrapolation,
  interpolate,
  makeMutable,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { workRowParts } from '@ramu/shared/chat/workRow'
import { PROSE } from '@ramu/shared/prose'
import { TEXT_SCALE, font, useTheme } from '../theme'
import { pulsePhase } from '@ramu/shared/pulse'
import { EXIT_MS, motionMs, pulseLevel } from '../runtime/motionPhysics'
import { ChevronDown, ChevronRight } from '../icons'
import { useScreenCovered } from './screenCovered'
import { T } from './ui'

// The system "Reduce Motion" setting, read once at start and kept current. The startup screen waits for the first
// read, so a screen that decides on mount (an entrance, the mark drawing itself) already sees the real value.
let reduceMotion = false
const reduceMotionListeners = new Set<(value: boolean) => void>()
const setReduceMotion = (value: boolean) => {
  reduceMotion = value
  for (const listener of reduceMotionListeners) listener(value)
}
void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion)
AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)

/** The one enter and leave curve (`cubic-bezier(.2,.8,.2,1)`): it moves at once and settles gently. */
export const ENTER_EASING = ReEasing.bezier(0.2, 0.8, 0.2, 1)

/** Honors the system "Reduce Motion" setting, as the desktop does with prefers-reduced-motion. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(reduceMotion)
  useEffect(() => {
    setReduced(reduceMotion)
    reduceMotionListeners.add(setReduced)
    return () => {
      reduceMotionListeners.delete(setReduced)
    }
  }, [])
  return reduced
}

/** The shared pulse's clock, in passes: its fraction is the phase. One for everything on screen that breathes. */
const pulseClock = makeMutable(0)
/** An hour of passes in one ramp: a repeat for each pass would lose part of a frame every time and drift off the clock. */
const PULSE_PASSES = 1800
let pulsing = 0

/** Runs the clock for one more user, from the wall clock's phase, until the returned function lets go. */
function holdPulse() {
  if (pulsing++ === 0) {
    const from = pulsePhase(Date.now())
    pulseClock.value = from
    const ramp = { duration: PULSE_PASSES * PULSE.periodMs, easing: ReEasing.linear }
    pulseClock.value = withRepeat(withTiming(from + PULSE_PASSES, ramp), -1)
  }
  return () => {
    if (--pulsing === 0) cancelAnimation(pulseClock)
  }
}

/**
 * The shared pulse on the UI thread, started at the wall clock's phase by its first user and stopped with its last, so
 * marks and labels that appeared at different moments move together. Draw nothing moving while `moving` is false
 * (Reduce Motion, a covered screen, or `active` off): the clock may still run for the screen on top.
 */
export function usePulse(active = true) {
  const reduced = useReducedMotion()
  const covered = useScreenCovered()
  const moving = active && !reduced && !covered
  useEffect(() => (moving ? holdPulse() : undefined), [moving])
  return { clock: pulseClock, moving, reduced }
}

/**
 * A working label: the muted text with a bright copy over it that breathes in and out. A highlight sweeping across, as
 * the desktop draws with a gradient, needs a mask the phone does not have; built from stacked bands it showed as
 * steps, and its moving copies sat a little off the text. One still copy that only changes opacity lies exactly on the
 * label and costs a single animated layer.
 */
export function Shimmer({
  children,
  size = font.control,
  style,
}: {
  children: ReactNode
  size?: number
  style?: StyleProp<TextStyle>
}) {
  const { clock, moving, reduced } = usePulse()
  // `moving` is named as a dependency: a label mounted under another screen must light up once it is uncovered.
  const lit = useAnimatedStyle(() => ({ opacity: moving ? pulseLevel(clock.value) : 0 }), [moving])
  // The muted text fades out as the copy fades in: both at full opacity, their edges add up and the label looks bold.
  const base = useAnimatedStyle(() => ({ opacity: moving ? 1 - pulseLevel(clock.value) : 1 }), [moving])
  const textStyle = [{ fontVariant: ['tabular-nums' as const] }, style]
  return (
    <View style={{ minWidth: 0 }}>
      <Reanimated.View style={reduced ? null : base}>
        <T size={size} tone="text2" numberOfLines={1} style={textStyle}>
          {children}
        </T>
      </Reanimated.View>
      {reduced ? null : (
        <Reanimated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, lit]}
        >
          <T size={size} numberOfLines={1} style={textStyle}>
            {children}
          </T>
        </Reanimated.View>
      )}
    </View>
  )
}

/**
 * A tool's label: muted text, with a shimmer while the tool runs past a short delay, so a command that finishes at once
 * never flashes it. A finished tool reads as done without a highlight: a wipe on finishing would streak across rows the
 * list has just reused, before their width is known.
 */
export function ActivityText({
  active,
  children,
  size = font.control,
  code,
}: {
  active: boolean
  children: string
  size?: number
  /** The part of the words the machine was given (a command, a path), set in the code face at inline code's size. */
  code?: string
}) {
  const reduced = useReducedMotion()
  const { textSize } = useTheme()
  const parts = workRowParts(children, code)
  // A nested Text keeps the row's tone and line; only its face and size change, as inline code in a reply does.
  const words = parts ? (
    <>
      {parts.before}
      <Text style={{ fontFamily: font.mono, fontSize: size * PROSE.reply.code * TEXT_SCALE[textSize] }}>
        {parts.code}
      </Text>
      {parts.after}
    </>
  ) : (
    children
  )
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setSettled(true), TOOL_MOTION.shimmerDelayMs)
    return () => {
      clearTimeout(timer)
      setSettled(false)
    }
  }, [active])
  // The shimmer draws the same muted label under its highlight, so the row does not move when it starts or stops.
  return active && settled && !reduced ? (
    <Shimmer size={size}>{words}</Shimmer>
  ) : (
    <T size={size} tone="text2" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
      {words}
    </T>
  )
}

export function Arrive({ animate, identity, children }: { animate: boolean; identity?: string; children: ReactNode }) {
  const reduced = useReducedMotion()
  const enter = useRef(animate).current
  const previousIdentity = useRef(identity)
  const progress = useSharedValue(enter && !reduced ? 0 : 1)
  useEffect(() => {
    const changed = previousIdentity.current !== identity
    previousIdentity.current = identity
    if ((!enter && !changed) || reduced) {
      progress.value = 1
      return
    }
    progress.value = 0
    progress.value = withTiming(1, {
      duration: CHAT_MOTION.durationMs,
      easing: ReEasing.bezier(...CHAT_MOTION.easing),
    })
    return () => cancelAnimation(progress)
  }, [enter, identity, reduced, progress])
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * CHAT_MOTION.rise }],
  }))
  return <Reanimated.View style={style}>{children}</Reanimated.View>
}

const SENT_MS = SENT_MOTION.durationMs
/** When each sent message began rising, so the host's copy that replaces it mid-way carries on instead of restarting. */
const sentStarts = new Map<string, number>()
/**
 * The height each message on its way was drawn at. The host's copy is a new view whose text is measured again, and
 * for a frame it came out at another height, so the transcript jumped by a line as the copy took over; it keeps this
 * height until its own text has measured as tall, or briefly when the copy really is shorter.
 */
const sentHeights = new Map<string, number>()
const SENT_HOLD_MS = 250

/**
 * A message you just sent slides up a little into its place and fades in, with no scale or bounce, so its words keep
 * their size throughout. Only the drawing moves, never the layout, so the list's measured
 * sizes and its scroll position are untouched. `start` begins the rise; a row with the same `identity` mounted while it
 * runs (the host's copy of the message) continues it.
 */
export function SentArrive({ identity, start, children }: { identity: string; start: boolean; children: ReactNode }) {
  const reduced = useReducedMotion()
  const [from] = useState(() => {
    if (reduced) return 1
    const now = Date.now()
    if (start && !sentStarts.has(identity)) sentStarts.set(identity, now)
    const began = sentStarts.get(identity)
    return began === undefined ? 1 : Math.min(1, (now - began) / SENT_MS)
  })
  const progress = useSharedValue(from)
  useEffect(() => {
    if (from >= 1) return
    progress.value = withTiming(1, { duration: SENT_MS * (1 - from), easing: ReEasing.bezier(...SENT_MOTION.easing) })
    const forget = setTimeout(() => sentStarts.delete(identity), SENT_MS * 3)
    return () => {
      cancelAnimation(progress)
      clearTimeout(forget)
    }
  }, [from, identity, progress])
  const [held, setHeld] = useState(() => (start ? 0 : (sentHeights.get(identity) ?? 0)))
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setHeld(0), SENT_HOLD_MS)
    return () => clearTimeout(timer)
  }, [held])
  useEffect(
    () => () => {
      if (!start) sentHeights.delete(identity)
    },
    [identity, start],
  )
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, SENT_MOTION.opaqueAt], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: (1 - progress.value) * SENT_MOTION.rise }],
  }))
  return (
    <Reanimated.View style={[style, held ? { minHeight: held } : null]}>
      <View
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height
          if (start) sentHeights.set(identity, height)
          else if (held && height >= held - 0.5) setHeld(0)
        }}
      >
        {children}
      </View>
    </Reanimated.View>
  )
}

const COLLAPSE_MS = 120

/**
 * Disclosure panel shared by every expandable transcript block, matching the desktop: it opens at its full natural
 * height and fades in, and unmounts at once on close. Animating height with Reanimated inside a virtualized list
 * re-measured the row on every frame and could wedge Fabric's layout or nested disclosures at zero height; pure opacity
 * on a natural-height panel avoids layout thrash and cannot stick. The row's size changes once, in a single frame, so
 * the list re-anchors once instead of following a growing row; only the drawing fades.
 */
/**
 * Brings what a disclosure opened into view. The chat screen provides it for its transcript, so every expandable block
 * there behaves alike; anywhere else nothing is provided and a panel opens where it is.
 */
export const RevealOpened = createContext<((panel: ComponentRef<typeof View>) => void) | null>(null)

export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion()
  const opacity = useSharedValue(open ? 1 : 0)
  const wasOpen = useRef(open)
  const reveal = useContext(RevealOpened)
  const panel = useRef<ComponentRef<typeof View>>(null)
  // Set when the reader opens it, until the panel has its size: one drawn already open is not theirs to follow.
  // A layout effect, because the panel's size can arrive before the effect below has run.
  const opening = useRef(false)
  const shown = useRef(open)
  useLayoutEffect(() => {
    opening.current = open && !shown.current
    shown.current = open
  }, [open])
  useEffect(() => {
    const opened = open && !wasOpen.current
    wasOpen.current = open
    if (!open) {
      cancelAnimation(opacity)
      opacity.value = 0
      return
    }
    if (reduced || !opened) {
      cancelAnimation(opacity)
      opacity.value = 1
      return
    }
    opacity.value = 0
    opacity.value = withTiming(1, { duration: COLLAPSE_MS, easing: ENTER_EASING })
    return () => cancelAnimation(opacity)
  }, [open, reduced, opacity])
  const style = useAnimatedStyle(() => ({ opacity: reduced ? 1 : opacity.value }), [reduced])
  if (!open) return null
  return (
    <Reanimated.View
      ref={panel}
      style={style}
      onLayout={() => {
        if (!opening.current || !panel.current) return
        opening.current = false
        reveal?.(panel.current)
      }}
    >
      {children}
    </Reanimated.View>
  )
}

/**
 * Animates the next layout change (a group opening or closing) with the platform's own layout animator:
 * Core Animation on iOS, Android's view animator on Android. Rows below slide instead of jumping. Never for the
 * transcript or any other virtualized list: it resizes rows the list is measuring and anchoring, so the list jumps.
 */
export function animateLayout(duration = 220) {
  if (reduceMotion) return
  LayoutAnimation.configureNext({
    duration,
    create: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
      duration: duration * 0.8,
    },
    update: { type: LayoutAnimation.Types.easeInEaseOut },
    delete: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
      duration: duration * 0.6,
    },
  })
}

/**
 * A disclosure chevron that turns from right to down, as in iOS lists and Android expandable rows and as the desktop's
 * rows of work and reasoning turn. `flip`: a down chevron that flips to point up while open, as the desktop's Show more
 * under a long card turns.
 */
export function Disclosure({
  open,
  size = 14,
  color,
  flip = false,
}: {
  open: boolean
  size?: number
  color: string
  flip?: boolean
}) {
  const reduced = useReducedMotion()
  const turn = useSharedValue(open ? 1 : 0)
  useEffect(() => {
    turn.value = reduced ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 150, easing: ENTER_EASING })
    return () => cancelAnimation(turn)
  }, [open, reduced, turn])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * (flip ? 180 : 90)}deg` }] }))
  return (
    <Reanimated.View style={style}>
      {flip ? <ChevronDown size={size} color={color} /> : <ChevronRight size={size} color={color} />}
    </Reanimated.View>
  )
}

/** Keeps its child mounted while it fades and scales out, so floating buttons and toasts leave as smoothly as they arrive. */
/** `fade={false}` scales only: iOS liquid glass draws nothing under a parent whose opacity is animating. */
export function Presence({
  visible,
  children,
  style,
  fade = true,
}: {
  visible: boolean
  children: ReactNode
  style?: StyleProp<ViewStyle>
  fade?: boolean
}) {
  const reduced = useReducedMotion()
  const [mounted, setMounted] = useState(visible)
  const progress = useSharedValue(visible ? 1 : 0)
  useEffect(() => {
    if (visible) setMounted(true)
    // From wherever it is: shown again while leaving, it turns around instead of restarting.
    progress.value = withTiming(
      visible ? 1 : 0,
      { duration: motionMs(visible ? MOTION.enterMs : EXIT_MS, reduced), easing: ENTER_EASING },
      (finished) => {
        if (finished && !visible) scheduleOnRN(setMounted, false)
      },
    )
  }, [visible, reduced, progress])
  // A glass button that cannot fade grows from its centre instead; with a fade it only settles from 95%.
  const animated = useAnimatedStyle(() => ({
    ...(fade ? { opacity: progress.value } : {}),
    transform: [{ scale: interpolate(progress.value, [0, 1], [fade ? 0.95 : 0.01, 1]) }],
  }))
  if (!mounted) return null
  return (
    <Reanimated.View pointerEvents={visible ? 'box-none' : 'none'} style={[style, animated]}>
      {children}
    </Reanimated.View>
  )
}

/**
 * A floating button that swells a little under a held thumb and settles back on release, on the UI thread. Only the
 * drawn content scales: the Pressable around it keeps its frame, so the New Architecture never misreads the touch.
 */
export function PressGrow({ pressed, children }: { pressed: boolean; children: ReactNode }) {
  const reduced = useReducedMotion()
  const scale = useSharedValue(1)
  useEffect(() => {
    scale.value = withTiming(pressed && !reduced ? 1.18 : 1, {
      duration: pressed ? 120 : 160,
      easing: ENTER_EASING,
    })
  }, [pressed, reduced, scale])
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return <Reanimated.View style={style}>{children}</Reanimated.View>
}

/**
 * Folds its content away to nothing and back: height and opacity on the UI thread, no re-render per frame. The content
 * keeps its own natural height (measured once it has laid out), so a change in what it holds is followed.
 */
export function Collapsing({
  hidden,
  onPhaseChange,
  onNaturalHeight,
  children,
}: {
  hidden: boolean
  onPhaseChange?: (phase: import('../runtime/feedEnd').CollapsingPhase) => void
  onNaturalHeight?: (height: number) => void
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const natural = useSharedValue(-1)
  const progress = useSharedValue(hidden ? 0 : 1)
  const settled = useRef(onPhaseChange)
  settled.current = onPhaseChange
  const wasHidden = useRef(hidden)
  useEffect(() => {
    const changed = wasHidden.current !== hidden
    wasHidden.current = hidden
    const target = hidden ? 'hidden' : 'shown'
    if (changed) settled.current?.(hidden ? 'collapsing' : 'expanding')
    const duration = motionMs(hidden ? EXIT_MS : MOTION.enterMs, reduced)
    if (!changed || duration === 0) {
      progress.value = hidden ? 0 : 1
      if (changed) settled.current?.(target)
      return
    }
    const done = (finished?: boolean) => {
      if (finished) settled.current?.(target)
    }
    progress.value = withTiming(hidden ? 0 : 1, { duration, easing: ENTER_EASING }, (finished) => {
      if (finished) scheduleOnRN(done, finished)
    })
    return () => cancelAnimation(progress)
  }, [hidden, reduced, progress])
  const style = useAnimatedStyle(() =>
    natural.value < 0 ? {} : { height: natural.value * progress.value, opacity: progress.value, overflow: 'hidden' },
  )
  return (
    <Reanimated.View style={style} pointerEvents={hidden ? 'none' : 'auto'}>
      <View
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height
          natural.set(height)
          onNaturalHeight?.(height)
        }}
      >
        {children}
      </View>
    </Reanimated.View>
  )
}
