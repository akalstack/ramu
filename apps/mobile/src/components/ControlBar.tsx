import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { CONTROL_ACTION_LABEL, CONTROL_NUDGE_MS, type ControlBar as Bar } from '@ramu/shared/control/status'
import { font, radius, space, useTheme } from '../theme'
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

/**
 * Who has the page or screen and the one step that changes it: the only control button of a viewer, one line under its
 * toolbar. While an agent's turn is open the line keeps its place even when it is empty, so the picture does not move
 * each time the agent starts or stops using it.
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
  t(key: string): string
  onTake(): void
  onRelease(): void
}) {
  const { c } = useTheme()
  if (!bar.status && !turn) return null
  const { action } = bar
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
      <View
        style={{
          flexShrink: 1,
          paddingHorizontal: space.xs,
          borderRadius: radius.xs,
          backgroundColor: nudged ? c.accentSoft : 'transparent',
        }}
      >
        <T
          accessibilityLiveRegion="polite"
          size={font.control}
          tone={nudged ? 'text' : 'text2'}
          weight={nudged ? '600' : undefined}
          numberOfLines={1}
        >
          {bar.status ? t(bar.status) : ''}
        </T>
      </View>
      <View style={{ flex: 1 }} />
      {action ? (
        <Button
          kind="secondary"
          title={t(CONTROL_ACTION_LABEL[action])}
          disabled={disabled}
          onPress={action === 'take' ? onTake : onRelease}
          style={{ minHeight: TOUCH, flexShrink: 0 }}
        />
      ) : null}
    </View>
  )
}
