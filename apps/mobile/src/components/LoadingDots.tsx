import { useEffect } from 'react'
import { View } from 'react-native'
import Reanimated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { PULSE } from '@ramu/shared/tokens'
import { pulseOpacity } from '../runtime/motionPhysics'
import { useScreenCovered } from './screenCovered'

const STAGGER = 160 / PULSE.periodMs

/** One dot's brightness at `phase` of the cycle, run on the UI thread. */
function Dot({ loop, offset, color }: { loop: SharedValue<number>; offset: number; color: string }) {
  const style = useAnimatedStyle(() => ({ opacity: pulseOpacity((loop.value - offset + 1) % 1) }))
  return <Reanimated.View style={[{ width: 4, height: 4, borderRadius: 2, backgroundColor: color }, style]} />
}

/** The agent at work, as three dots breathing in turn in the surrounding text colour, like the desktop's. */
export function LoadingDots({ color }: { color: string }) {
  const reduced = useReducedMotion()
  const covered = useScreenCovered()
  const loop = useSharedValue(0)
  useEffect(() => {
    if (reduced || covered) return
    loop.value = 0
    loop.value = withRepeat(withTiming(1, { duration: PULSE.periodMs, easing: Easing.linear }), -1)
    return () => cancelAnimation(loop)
  }, [loop, reduced, covered])
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 12 }} accessibilityElementsHidden>
      {[0, 1, 2].map((index) => (
        <Dot key={index} loop={loop} offset={index * STAGGER} color={color} />
      ))}
    </View>
  )
}
