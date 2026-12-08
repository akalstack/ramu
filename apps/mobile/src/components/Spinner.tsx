import { useEffect } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Reanimated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { useTheme } from '../theme'

/** A turn a second, as the desktop's `animate-spin`. */
const TURN_MS = 1000

const SIZES = { small: 16, large: 24 } as const

/**
 * Something loading: the desktop's spinner, a thin open circle that turns (Lucide's loader-circle), in place of the
 * platform's petal spinner, so a phone and a desktop wait alike. Takes the props `ActivityIndicator` was given here.
 * A thread at work is not loading: it shows its status glyph, never this.
 */
export function Spinner({
  size = 'small',
  color,
  style,
  accessibilityLabel,
}: {
  size?: 'small' | 'large' | number
  color?: string
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  const px = typeof size === 'number' ? size : SIZES[size]
  const turn = useSharedValue(0)
  useEffect(() => {
    turn.value = withRepeat(withTiming(1, { duration: TURN_MS, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(turn)
  }, [turn])
  const spinning = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }))
  return (
    // The caller's padding, margin or scale sit on a still frame; only the circle inside turns, about its own centre.
    <View
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[{ alignSelf: 'center' }, style]}
    >
      <Reanimated.View style={[{ width: px, height: px }, spinning]}>
        <Svg width={px} height={px} viewBox="0 0 24 24" fill="none">
          <Path
            d="M21 12a9 9 0 1 1-6.219-8.56"
            stroke={color ?? c.text2}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Reanimated.View>
    </View>
  )
}
