import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Dimensions,
  Keyboard,
  LayoutAnimation,
  Platform,
  StyleSheet,
  UIManager,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { KeyboardProvider, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Reanimated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
  useDerivedValue,
  type SharedValue,
} from 'react-native-reanimated'
import { space } from '../theme'
import { ReadableColumn } from './ReadableColumn'
import { liquidGlass } from './Glass'

/**
 * Whether this app binary has the native keyboard tracker. Builds made before it was added do not, and drawing its view
 * there fails, so those keep the JavaScript lift below.
 */
export const nativeKeyboard = (() => {
  if (Platform.OS === 'web') return false
  try {
    return UIManager.hasViewManagerConfig('KeyboardControllerView')
  } catch {
    return false
  }
})()

/** Reports the system keyboard's frame to the UI thread every frame, so lifted chrome moves with the keys exactly. */
export function KeyboardMotion({ children }: { children: ReactNode }) {
  return nativeKeyboard ? <KeyboardProvider>{children}</KeyboardProvider> : <>{children}</>
}

/**
 * The keyboard's resting height, for a screen's own logic (scroll insets, following the end). It does not animate:
 * KeyboardLift moves the chrome with the keys on the UI thread.
 *
 * The lift moves layout, not a transform: the New Architecture measures views without a transform, so a button lifted by
 * one is measured where it would sit with the keyboard closed, and a tap that moves a hair is cancelled.
 */
export function useKeyboardHeight(onWillMove?: (to: number) => void) {
  const [height, setHeight] = useState(0)
  const notify = useRef(onWillMove)
  notify.current = onWillMove
  useEffect(() => {
    // Only the screen's own logic reads this; the lift follows the keys on the UI thread (KeyboardLift). Animating every
    // layout through JavaScript started late on a busy screen and dragged behind the keyboard.
    const move = (to: number) => {
      // Before the state change renders, so a screen can note whether the reader was at the bottom.
      notify.current?.(to)
      setHeight(to)
    }
    if (Platform.OS === 'android') {
      const show = Keyboard.addListener('keyboardDidShow', (e) => move(e.endCoordinates.height))
      const hide = Keyboard.addListener('keyboardDidHide', () => move(0))
      return () => {
        show.remove()
        hide.remove()
      }
    }
    if (Platform.OS !== 'ios') return
    const frame = Keyboard.addListener('keyboardWillChangeFrame', (e) =>
      move(Math.max(0, Dimensions.get('window').height - e.endCoordinates.screenY)),
    )
    const hide = Keyboard.addListener('keyboardWillHide', () => move(0))
    return () => {
      frame.remove()
      hide.remove()
    }
  }, [])
  return { height }
}

/**
 * Bottom padding that keeps in-flow content (not floating chrome) snug above the keyboard, laid out with the keyboard's
 * own animation, the way KeyboardAvoidingView does it. Measured from the screen's bottom edge, so it is right inside
 * page sheets too, where KeyboardAvoidingView needs a guessed offset. The home-indicator padding is taken back out.
 */
export function useKeyboardInset() {
  const insets = useSafeAreaInsets()
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const move = (to: number, duration: number) => {
      if (duration)
        LayoutAnimation.configureNext({ duration, update: { duration, type: LayoutAnimation.Types.keyboard } })
      setHeight(to)
    }
    if (Platform.OS === 'android') {
      const show = Keyboard.addListener('keyboardDidShow', (e) => move(e.endCoordinates.height, 220))
      const hide = Keyboard.addListener('keyboardDidHide', () => move(0, 220))
      return () => {
        show.remove()
        hide.remove()
      }
    }
    if (Platform.OS !== 'ios') return
    const frame = Keyboard.addListener('keyboardWillChangeFrame', (e) =>
      move(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY), e.duration),
    )
    const hide = Keyboard.addListener('keyboardWillHide', (e) => move(0, e.duration))
    return () => {
      frame.remove()
      hide.remove()
    }
  }, [])
  return height ? Math.max(0, height - Math.max(0, insets.bottom - space.s)) : 0
}

/**
 * Pins its children to the bottom edge and lifts them above the keyboard. The home-indicator padding
 * the children carry is hidden behind the keys, so it is taken back out to keep them snug.
 */
export function KeyboardLift({
  keyboard,
  gap = 0,
  children,
  style,
}: {
  keyboard: ReturnType<typeof useKeyboardHeight>
  /** Extra room the children keep below them while the keys are down (ComposerDock's gap over a tab bar). */
  gap?: number
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const insets = useSafeAreaInsets()
  // iOS: the home-indicator padding the children carry hides behind the keys, so lift a little less than the keyboard.
  // Android reports the keyboard height without the navigation-bar inset (edge to edge), so the children's own bottom
  // padding would sit under the keys: lift a little more instead, leaving them `space.s` above the keyboard. A gap
  // kept over a tab bar is taken over by the rising keys too, so the box ends `space.s` above them either way.
  const slack = (Platform.OS === 'android' ? -space.s : Math.max(0, insets.bottom - space.s)) + gap
  if (Platform.OS !== 'web')
    return (
      <NativeLift slack={slack} lift={keyboard.height ? Math.max(0, keyboard.height - slack) : 0} style={style}>
        {children}
      </NativeLift>
    )
  const lift = keyboard.height ? Math.max(0, keyboard.height - slack) : 0
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, style, { bottom: lift }]}>
      {children}
    </View>
  )
}

function useControllerFrame(): SharedValue<number> {
  const { height } = useReanimatedKeyboardAnimation()
  // It runs from 0 to minus the keyboard's height, ready for a translate; layout takes the positive height instead.
  return useDerivedValue(() => -height.value)
}

function useReanimatedFrame(): SharedValue<number> {
  return useAnimatedKeyboard().height
}

/**
 * The keyboard's height on the UI thread, every frame of the system's own animation. Builds with keyboard-controller use
 * it; older ones use Reanimated's tracker, which every build has. Chosen once, so the hooks never change between renders.
 */
const useKeyboardFrame = nativeKeyboard ? useControllerFrame : useReanimatedFrame

/** The lift, frame by frame on the UI thread, in step with the system keyboard's own animation. */
/**
 * Layout goes straight to where the keyboard will rest, so a tap is measured at the button's real place from the start;
 * a translate covers the distance the keys have yet to travel and reaches zero as they settle. Animating layout from
 * the UI thread left Pressable measuring the old place, and the first tap on Send was cancelled.
 */
function NativeLift({
  slack,
  lift,
  style,
  children,
}: {
  slack: number
  /** Where the keyboard rests, from its will-show event. */
  lift: number
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const height = useKeyboardFrame()
  // Reanimated's plugin captures lift and slack itself; a dependency list is for the web and warns on a phone.
  const following = useAnimatedStyle(() => ({ transform: [{ translateY: lift - Math.max(0, height.value - slack) }] }))
  return (
    <Reanimated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, style, { bottom: lift }, following]}>
      {children}
    </Reanimated.View>
  )
}

/**
 * In-flow content kept snug above the keyboard. Its bottom padding follows the keyboard's own frame on the UI thread,
 * every frame, so the content and anything centred in it move with the keys and never run ahead or snap back. The
 * home-indicator padding the content carries is taken back out, as useKeyboardInset does. `gap` is the space kept
 * below the content while the keyboard is down; the rising keyboard takes it over instead of the two adding up.
 */
export function KeyboardPadding({
  style,
  gap = 0,
  children,
}: {
  style?: StyleProp<ViewStyle>
  gap?: number
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const slack = Platform.OS === 'android' ? 0 : Math.max(0, insets.bottom - space.s)
  return Platform.OS === 'web' ? (
    <WebPadding style={style} gap={gap}>
      {children}
    </WebPadding>
  ) : (
    <NativePadding slack={slack} gap={gap} style={style}>
      {children}
    </NativePadding>
  )
}

function WebPadding({ style, gap, children }: { style?: StyleProp<ViewStyle>; gap: number; children: ReactNode }) {
  return <View style={[style, { paddingBottom: Math.max(gap, useKeyboardInset()) }]}>{children}</View>
}

function NativePadding({
  slack,
  gap,
  style,
  children,
}: {
  slack: number
  gap: number
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const height = useKeyboardFrame()
  // Layout, not a transform, so a button above the keys is measured where it is drawn and its taps are not cancelled.
  const padding = useAnimatedStyle(() => ({ paddingBottom: Math.max(gap, height.value - slack) }))
  return <Reanimated.View style={[style, padding]}>{children}</Reanimated.View>
}

/** The room the message box over the iPhone's floating tab bar keeps from it, and the box's own side margin. */
const TAB_BAR_GAP = space.s + 2
/** Where iOS 26's floating tab bar starts from each side of an iPhone, so the box above it shares its edges. */
const TAB_BAR_EDGE = 21
/** The message box's own side margin inside the dock (Composer's Glass). */
const COMPOSER_MARGIN = space.s + 2

/**
 * How a message box over the tab bar sits: the iPhone's bar floats at the bottom (on iPad it is at the top or a
 * sidebar), so there the box keeps a gap above it and, with Liquid Glass, lines up with its edges.
 */
export function tabBarDock(overTabBar: boolean) {
  if (!overTabBar || Platform.OS !== 'ios' || Platform.isPad) return { gap: 0, inset: 0 }
  return { gap: TAB_BAR_GAP, inset: liquidGlass ? TAB_BAR_EDGE - COMPOSER_MARGIN : 0 }
}

/** Shared floating input surface for threads and side questions. Keep keyboard lift and safe-area padding in one place. */
export function ComposerDock({
  children,
  onLayout,
  overTabBar = false,
}: {
  children: ReactNode
  onLayout?: (event: LayoutChangeEvent) => void
  /** Sits above the tab bar (Ramu's home chat): pass the same to KeyboardLift's gap via tabBarDock. */
  overTabBar?: boolean
}) {
  const insets = useSafeAreaInsets()
  const { gap, inset } = tabBarDock(overTabBar)
  return (
    <View
      onLayout={onLayout}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: Math.max(insets.bottom, space.s) + gap,
        paddingTop: space.xs,
        paddingHorizontal: inset,
      }}
    >
      {/* Lined up with the transcript's readable column on a tablet. */}
      <ReadableColumn>{children}</ReadableColumn>
    </View>
  )
}
