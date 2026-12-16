import { useEffect, useState } from 'react'
import { Platform, Pressable } from 'react-native'
import Reanimated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { ENTER_EASING, useReducedMotion } from './Motion'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { font, radius, space, useTheme } from '../theme'
import { T, tap, type Icon } from './ui'

const SIZE = 56
/** A press answers within one beat and settles without overshoot. */
const PRESS = { duration: 120, easing: ENTER_EASING }
const COLLAPSE = { duration: 180, easing: ENTER_EASING }
const ICON_PAD = (SIZE - 24) / 2

/**
 * A screen's main action, floating at the bottom end of the screen over its content: one size, shadow, offset and press
 * feedback for every screen. Floating controls are fully round. With a `label` it is a pill (icon and words) that
 * shrinks to the icon while `collapsed` (the page scrolling); the label stays its accessible name either way.
 *
 * It sits `space.l` above the bottom edge. A page under the tab bar already ends above it; a page without one passes
 * `overSystemBar` so it also clears the home indicator or navigation bar. The page leaves room under its last content
 * with `FLOATING_ACTION_CLEARANCE`. The tab lists' create buttons stay Android-only (iOS keeps theirs in the navigation
 * bar); `everywhere` draws it on iOS too.
 */
export function FloatingActionButton({
  icon: I,
  label,
  onPress,
  overSystemBar = false,
  collapsed = false,
  extended = false,
  everywhere = false,
  disabled = false,
}: {
  icon: Icon
  label: string
  onPress(): void
  overSystemBar?: boolean
  /** Show the label next to the icon, until `collapsed`. */
  extended?: boolean
  collapsed?: boolean
  everywhere?: boolean
  disabled?: boolean
}) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const pressed = useSharedValue(0)
  const [labelWidth, setLabelWidth] = useState(0)
  const open = extended && !collapsed && labelWidth > 0
  const width = useSharedValue(SIZE)
  const target = open ? ICON_PAD * 2 + 24 + 8 + labelWidth : SIZE
  useEffect(() => {
    width.value = reduced ? target : withTiming(target, COLLAPSE)
  }, [width, target, reduced])
  const shape = useAnimatedStyle(() => ({
    width: width.value,
    transform: [{ scale: reduced ? 1 : 1 - 0.06 * pressed.value }],
  }))
  if (!everywhere && Platform.OS !== 'android') return null
  return (
    <Reanimated.View
      pointerEvents="box-none"
      style={[
        {
          position: 'absolute',
          right: space.l,
          bottom: space.l + (overSystemBar ? insets.bottom : 0),
          height: SIZE,
          borderRadius: radius.full,
          overflow: 'hidden',
          backgroundColor: c.primary,
          opacity: disabled ? 0.5 : 1,
          elevation: 6,
          shadowColor: '#000',
          shadowOpacity: 0.22,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
        },
        shape,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPressIn={() => (pressed.value = withTiming(1, PRESS))}
        onPressOut={() => (pressed.value = withTiming(0, PRESS))}
        onPress={() => {
          tap()
          onPress()
        }}
        android_ripple={{ color: 'rgba(255,255,255,0.24)', borderless: false }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: ICON_PAD, gap: 8 }}
      >
        <I size={24} color={c.primaryInk} strokeWidth={2} />
        {extended ? (
          <T
            size={font.body}
            weight="600"
            numberOfLines={1}
            style={{ color: c.primaryInk, flexShrink: 0 }}
            onLayout={(event) => setLabelWidth(Math.ceil(event.nativeEvent.layout.width))}
          >
            {label}
          </T>
        ) : null}
      </Pressable>
    </Reanimated.View>
  )
}

/** Bottom padding that lets a page's last content scroll clear of a floating action button. */
export const FLOATING_ACTION_CLEARANCE = SIZE + space.l * 2
