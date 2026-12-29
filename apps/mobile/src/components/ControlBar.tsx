import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Platform, View } from 'react-native'
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated'
import {
  CONTROL_ACTION_LABEL,
  CONTROL_NUDGE_MS,
  type ControlBar as Bar,
  type ControlTone,
} from '@ramu/shared/control/status'
import { font, radius, space, useTheme } from '../theme'
import { pulseOpacity } from '../runtime/motionPhysics'
import { CircleAlert } from '../icons'
import { usePulse } from './Motion'
import { Spinner } from './Spinner'
import { Button, T } from './ui'

const TOUCH = 44

/** Makes the bar stand out for a moment and says it once, after a touch on something that is not the person's to use. */
export function useControlNudge(said: string | null): [boolean, () => void] {
  const [nudged, setNudged] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const nudge = useCallback(() => {
    clearTimeout(timer.current)
    if (said) AccessibilityInfo.announceForAccessibility(said)
    setNudged(true)
    timer.current = setTimeout(() => setNudged(false), CONTROL_NUDGE_MS)
  }, [said])
  return [nudged, nudge]
}

const MARK = 12
const DOT = 7

/** The agent's dot, with the slow pulse of running work; still with Reduce Motion. */
function AgentDot() {
  const { c } = useTheme()
  const { clock, moving } = usePulse()
  const style = useAnimatedStyle(() => ({ opacity: moving ? pulseOpacity(clock.value) : 1 }), [moving])
  return (
    <Reanimated.View style={[{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: c.accent }, style]} />
  )
}

/** The sign before a status, by shape as well as colour: a warning, a spinner, the agent's full dot or an empty one. */
function StatusMark({ tone }: { tone: ControlTone | null }) {
  const { c } = useTheme()
  return (
    <View style={{ width: MARK, alignItems: 'center' }}>
      {tone === 'error' ? (
        <CircleAlert size={MARK} color={c.bad} />
      ) : tone === 'busy' ? (
        <Spinner size={MARK} color={c.text2} />
      ) : tone === 'agent' ? (
        <AgentDot />
      ) : (
        <View style={{ width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 1, borderColor: c.text2 }} />
      )}
    </View>
  )
}

/** iOS has no live regions, so each new status is said there; Android reads the row's own. */
function SaidOnChange({ text }: { text: string }) {
  useEffect(() => {
    if (Platform.OS === 'ios' && text) AccessibilityInfo.announceForAccessibility(text)
  }, [text])
  return null
}

/**
 * The one status of a viewer and the one step that changes who has it, in a line under its toolbar: what is wrong, what
 * it waits for, or who has the page or screen. While the agent acts the eye sees what it does; a screen reader hears
 * only who has it. While an agent's turn is open the line keeps its place even when it is empty, so the picture does
 * not move each time the agent starts or stops using it.
 */
export function ControlBar({
  bar,
  turn,
  nudged,
  disabled,
  t,
  onTake,
  onRelease,
}: {
  bar: Bar
  turn: boolean
  nudged: boolean
  disabled: boolean
  t(key: string, values?: Record<string, string>): string
  onTake(): void
  onRelease(): void
}) {
  const { c } = useTheme()
  if (!bar.status && !turn) return null
  const { action, tone, doing } = bar
  const full = bar.status ? t(bar.status, bar.values) : ''
  return (
    <View
      style={{
        minHeight: TOUCH,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingLeft: space.m,
        paddingRight: space.s,
      }}
    >
      <SaidOnChange text={full} />
      {full ? (
        <View
          accessible
          accessibilityLabel={full}
          accessibilityLiveRegion="polite"
          style={{
            flexShrink: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.xs,
            paddingHorizontal: space.xs,
            borderRadius: radius.xs,
            backgroundColor: nudged ? c.accentSoft : 'transparent',
          }}
        >
          <StatusMark tone={tone} />
          <T
            size={font.control}
            tone={nudged || tone === 'error' ? 'text' : 'text2'}
            weight={nudged ? '600' : undefined}
            numberOfLines={1}
            style={{ flexShrink: 1, ...(tone === 'agent' && !nudged ? { color: c.accent } : {}) }}
          >
            {doing ? t(doing.text, doing.values) : full}
          </T>
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      {action ? (
        <Button
          kind="secondary"
          size="sm"
          title={t(CONTROL_ACTION_LABEL[action])}
          disabled={disabled}
          onPress={action === 'take' ? onTake : onRelease}
          style={{ flexShrink: 0 }}
        />
      ) : null}
    </View>
  )
}
