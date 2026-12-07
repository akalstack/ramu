/**
 * StatusGlyph: the one status language, the same as the desktop's `StatusGlyph`.
 *
 *   <StatusGlyph status="running" />  // status: 'running' | 'needs-you' | 'failed' | 'done' | 'idle'
 *   <StatusGlyph status={statusKind(thread)} size={12} label={say('Waiting on you')} />
 *
 * - running: a violet open ring, the app's only looping animation; Reduce Motion leaves it a still ring.
 * - needs-you: an amber dot with a halo, the only state with a halo.
 * - failed: a red dot. done: a green check. idle: a hollow grey circle.
 * Every state draws in the same `size` box, so swapping a row's state never moves anything. Colour always comes with
 * a shape, so the states read without colour too. `label` replaces the state's spoken name; pass `label={null}` when
 * the words beside the glyph already say it.
 */
import { MOTION, statusColor, type StatusKind } from '@ramu/shared/tokens'
import { View } from 'react-native'
import Reanimated, { Easing, useAnimatedStyle, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'
import { useSay } from '../i18n'
import { useTheme } from '../theme'
import { sharedLoop, useReducedMotion } from './Motion'
import { useScreenCovered } from './screenCovered'

const NAMES: Record<StatusKind, string> = {
  running: 'Running',
  'needs-you': 'Needs you',
  failed: 'Failed',
  done: 'Done',
  idle: 'Idle',
}

/** One turn every MOTION.spinMs, on one clock for every running ring on screen. */
const spin = sharedLoop((value) => {
  value.value = withRepeat(withTiming(1, { duration: MOTION.spinMs, easing: Easing.linear }), -1)
})

function RunningRing({ size, color }: { size: number; color: string }) {
  const reduced = useReducedMotion()
  const covered = useScreenCovered()
  spin.useRunning(!reduced && !covered)
  const turning = useAnimatedStyle(() => ({
    transform: [{ rotate: `${reduced ? 0 : spin.value.value * 360}deg` }],
  }))
  return (
    <Reanimated.View style={[{ width: size, height: size }, turning]}>
      <Svg width={size} height={size} viewBox="0 0 14 14">
        <Circle cx={7} cy={7} r={4.6} stroke={color} strokeOpacity={0.25} strokeWidth={1.75} fill="none" />
        {/* The two solid quarters, top and right, as the desktop draws them. */}
        <Path d="M7 2.4 A4.6 4.6 0 0 1 11.6 7" stroke={color} strokeWidth={1.75} strokeLinecap="round" fill="none" />
      </Svg>
    </Reanimated.View>
  )
}

export function StatusGlyph({
  status,
  size = 14,
  label,
}: {
  status: StatusKind
  size?: number
  label?: string | null
}) {
  const { c } = useTheme()
  const say = useSay()
  const color = statusColor(c, status)
  const spoken = label === null ? undefined : (label ?? say(NAMES[status]))
  return (
    <View
      accessible={spoken !== undefined}
      accessibilityLabel={spoken}
      importantForAccessibility={spoken === undefined ? 'no-hide-descendants' : 'auto'}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
    >
      {status === 'running' ? (
        <RunningRing size={size} color={color} />
      ) : (
        <Svg width={size} height={size} viewBox="0 0 14 14">
          {status === 'needs-you' ? (
            <>
              <Circle cx={7} cy={7} r={6.5} fill={c.needWash} />
              <Circle cx={7} cy={7} r={4} fill={color} />
            </>
          ) : status === 'failed' ? (
            <Circle cx={7} cy={7} r={4} fill={color} />
          ) : status === 'done' ? (
            <Path
              d="M3.6 7.3 L6 9.6 L10.6 4.6"
              stroke={color}
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ) : (
            <Circle cx={7} cy={7} r={3.9} stroke={color} strokeOpacity={0.8} strokeWidth={1.5} fill="none" />
          )}
        </Svg>
      )}
    </View>
  )
}
