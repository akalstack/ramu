import { useEffect, useRef } from 'react'
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import { RefreshCw, type LucideProps } from '../icons'

/** One turn, as on the desktop (`.refresh-turn` in styles.css). */
const TURN_MS = 1000
/** Far more turns than any read takes. */
const MANY = 10_000

/** Where the icon stops, in whole turns: the end of the turn it is on, and of a first one it had no time to begin. */
export function turnEnd(turned: number): number {
  'worklet'
  return Math.floor(turned) + 1
}

/**
 * The arrows of a button that reads something again, as the desktop's: they turn from the tap at one speed and finish
 * the turn they are on, so a read that ends at once still shows one whole turn and none ends in a jump. Only the icon
 * goes on; what was read shows as soon as it is there.
 */
export function RefreshIcon({ busy, ...icon }: LucideProps & { busy: boolean }) {
  const turn = useSharedValue(0)
  const turning = useRef(false)
  useEffect(() => {
    if (busy === turning.current) return
    turning.current = busy
    scheduleOnUI((on: boolean) => {
      'worklet'
      const to = on ? turn.value + MANY : turnEnd(turn.value)
      turn.value = withTiming(to, { duration: (to - turn.value) * TURN_MS, easing: Easing.linear })
    }, busy)
  }, [busy, turn])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${(turn.value % 1) * 360}deg` }] }))
  return (
    <Reanimated.View style={style}>
      <RefreshCw {...icon} />
    </Reanimated.View>
  )
}
