import { View } from 'react-native'
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated'
import { PULSE } from '@ramu/shared/tokens'
import { pulseOpacity } from '../runtime/motionPhysics'
import { usePulse } from './Motion'

const STAGGER = 160 / PULSE.periodMs

/** One dot, `offset` of a pass behind the shared pulse, run on the UI thread. */
function Dot({ offset, color }: { offset: number; color: string }) {
  const { clock, moving } = usePulse()
  const style = useAnimatedStyle(() => ({ opacity: moving ? pulseOpacity(clock.value - offset) : 1 }), [moving, offset])
  return <Reanimated.View style={[{ width: 4, height: 4, borderRadius: 2, backgroundColor: color }, style]} />
}

/** The agent at work, as three dots breathing in turn in the surrounding text colour, like the desktop's. */
export function LoadingDots({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 12 }} accessibilityElementsHidden>
      {[0, 1, 2].map((index) => (
        <Dot key={index} offset={index * STAGGER} color={color} />
      ))}
    </View>
  )
}
