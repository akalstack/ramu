import { Platform, Pressable } from 'react-native'
import Reanimated, { LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Glass } from './Glass'
import { Spinner } from './Spinner'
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
  busy = false,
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
  /** At work on what it was pressed for, which its label says; another press does nothing. */
  busy?: boolean
}) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const pressed = useSharedValue(0)
  const shape = useAnimatedStyle(() => ({ transform: [{ scale: reduced ? 1 : 1 - 0.06 * pressed.value }] }))
  if (!everywhere && Platform.OS !== 'android') return null
  // Android keeps the Material look (a primary surface); iOS draws the same glass as the header's pills.
  const android = Platform.OS === 'android'
  const ink = android ? c.primaryInk : c.text
  return (
    <Reanimated.View
      pointerEvents="box-none"
      // The pill is sized to its content, so the label is never clipped; it grows and shrinks as the label comes and goes.
      layout={reduced ? undefined : LinearTransition.duration(COLLAPSE.duration)}
      style={[
        { position: 'absolute', right: space.l, bottom: space.l + (overSystemBar ? insets.bottom : 0) },
        { opacity: disabled ? 0.5 : 1 },
        shape,
      ]}
    >
      <Glass floating interactive radius={radius.full} tint={android ? c.primary : undefined}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: disabled || busy, busy }}
          disabled={disabled || busy}
          onPressIn={() => (pressed.value = withTiming(1, PRESS))}
          onPressOut={() => (pressed.value = withTiming(0, PRESS))}
          onPress={() => {
            tap()
            onPress()
          }}
          android_ripple={{ color: 'rgba(255,255,255,0.24)', borderless: false }}
          style={{
            height: SIZE,
            minWidth: SIZE,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingHorizontal: ICON_PAD,
          }}
        >
          {busy ? <Spinner color={ink} /> : <I size={24} color={ink} strokeWidth={2} />}
          {extended && !collapsed ? (
            <T size={font.body} weight="600" numberOfLines={1} style={{ color: ink, fontVariant: ['tabular-nums'] }}>
              {label}
            </T>
          ) : null}
        </Pressable>
      </Glass>
    </Reanimated.View>
  )
}

/** Bottom padding that lets a page's last content scroll clear of a floating action button. */
export const FLOATING_ACTION_CLEARANCE = SIZE + space.l * 2
