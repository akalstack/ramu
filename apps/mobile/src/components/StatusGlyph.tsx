/**
 * StatusGlyph: the one status language, the same as the desktop's `StatusGlyph`.
 *
 *   <StatusGlyph status="running" />  // status: 'running' | 'needs-you' | 'failed' | 'done' | 'idle'
 *   <StatusGlyph status={statusKind(thread)} size={12} label={say('Waiting on you')} />
 *
 * - running: a steady violet dot in a soft halo that breathes, the app's only looping mark; Reduce Motion holds the
 *   halo still. No spinner: a thread at work is not loading.
 * - needs-you: an amber dot with a still halo.
 * - failed: a red dot. done: a green check. idle: a hollow grey circle.
 * - `waiting` on idle: three small dots, for a thread whose agent waits on threads at work, as on the desktop.
 * - `held` on idle: the idle shapes in the running colour, for a thread that is not done but waits its turn.
 * Every state draws in the same `size` box, so swapping a row's state never moves anything. Colour always comes with
 * a shape, so the states read without colour too. `label` replaces the state's spoken name; pass `label={null}` when
 * the words beside the glyph already say it.
 */
import { statusColor, type StatusKind } from '@ramu/shared/tokens'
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

/** One breath of the running halo, out and back, as the desktop's. */
const BREATH_MS = 1800

/** The running halo's breath, 0 to 1 and back, on one clock for every running mark on screen. */
const breath = sharedLoop((value) => {
  value.value = withRepeat(withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.ease) }), -1, true)
})

/** A steady dot (r 3.6 of 14) in a halo (r 6) whose opacity and scale breathe, on the UI thread. */
function RunningDot({ size, color, goal, still }: { size: number; color: string; goal?: boolean; still?: boolean }) {
  const reduced = useReducedMotion() || !!still
  const covered = useScreenCovered()
  breath.useRunning(!reduced && !covered)
  const halo = (size * (goal ? 8 : 12)) / 14
  const breathing = useAnimatedStyle(() => {
    const t = reduced ? 1 : breath.value.value
    return { opacity: reduced ? 0.16 : 0.08 + 0.18 * t, transform: [{ scale: reduced ? 1 : 0.62 + 0.38 * t }] }
  })
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Reanimated.View
        style={[
          { position: 'absolute', width: halo, height: halo, borderRadius: halo / 2, backgroundColor: color },
          breathing,
        ]}
      />
      <Svg width={size} height={size} viewBox="0 0 14 14">
        {goal ? (
          <>
            <Circle cx={7} cy={7} r={6} stroke={color} strokeWidth={1.4} fill="none" />
            <Circle cx={7} cy={7} r={2.2} fill={color} />
          </>
        ) : (
          <Circle cx={7} cy={7} r={3.6} fill={color} />
        )}
      </Svg>
    </View>
  )
}

export function StatusGlyph({
  status,
  size = 14,
  label,
  goal,
  waiting,
  held,
  still,
}: {
  status: StatusKind
  /** An idle mark for a thread that is not done (it waits its turn, or its threads work): the running colour, softened. */
  held?: boolean
  /** An idle thread whose agent waits on other threads at work: three small grey dots rather than the hollow circle. */
  waiting?: boolean
  /** A running thread that works toward a goal: a ring around the breathing dot, its goal's target, as on the desktop. */
  goal?: boolean
  /** A running mark that does not breathe, for a list of items where many would move at once. */
  still?: boolean
  size?: number
  label?: string | null
}) {
  const { c } = useTheme()
  const say = useSay()
  const color = held && status === 'idle' ? statusColor(c, 'running') : statusColor(c, status)
  const spoken = label === null ? undefined : (label ?? say(NAMES[status]))
  return (
    <View
      accessible={spoken !== undefined}
      accessibilityLabel={spoken}
      importantForAccessibility={spoken === undefined ? 'no-hide-descendants' : 'auto'}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
    >
      {status === 'running' ? (
        <RunningDot size={size} color={color} goal={goal} still={still} />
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
          ) : waiting ? (
            <>
              <Circle cx={3} cy={7} r={1.4} fill={color} />
              <Circle cx={7} cy={7} r={1.4} fill={color} />
              <Circle cx={11} cy={7} r={1.4} fill={color} />
            </>
          ) : (
            <Circle cx={7} cy={7} r={3.9} stroke={color} strokeOpacity={0.8} strokeWidth={1.5} fill="none" />
          )}
        </Svg>
      )}
    </View>
  )
}
