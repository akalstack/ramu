import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import { View } from 'react-native'
import Reanimated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from '../icons'
import { Glass } from './Glass'
import { useTheme } from '../theme'
import type { Direction, TerminalGestureState } from '../runtime/terminalGesture'

export interface GesturePad {
  /** Draws where the cursor is steered, or nothing once the finger lifts. */
  show(state: Pick<TerminalGestureState, 'direction' | 'speed'> | null): void
}
const SIZE = 112
/** Where each direction sits: one on each side of the centre. */
const SPOT = 34
const RING = 31
const CENTER = (SIZE - SPOT) / 2
const keys: Record<Direction, { left: number; top: number }> = {
  up: { left: CENTER, top: CENTER - RING },
  down: { left: CENTER, top: CENTER + RING },
  left: { left: CENTER - RING, top: CENTER },
  right: { left: CENTER + RING, top: CENTER },
}
const chevrons = { up: ChevronUp, down: ChevronDown, left: ChevronLeft, right: ChevronRight }

/**
 * The cursor pad shown while a held arrow key or a hold in the terminal steers its cursor: a plain glass panel with an arrow on each
 * side, fixed on the right edge. The arrow being sent turns the accent color and stacks more chevrons as the cursor speeds
 * up, on the glass itself rather than a disc of its own, so how far the finger has travelled reads at a glance without following it. On Android, which has
 * no glass, it is a raised surface over the terminal.
 */
export function TerminalGestureOverlay({ ref }: { ref: Ref<GesturePad> }) {
  const { c } = useTheme()
  // Kept in here: the pad changes many times a second, and the terminal around it need not draw again for that.
  const [state, setState] = useState<Pick<TerminalGestureState, 'direction' | 'speed'> | null>(null)
  useImperativeHandle(ref, () => ({ show: setState }), [])
  const strength = useSharedValue(0)
  const speed = state?.direction ? state.speed : 0
  useEffect(() => {
    // Retarget from the current presentation value: easing off drains the key at once rather than after a key repeat.
    strength.value = withTiming(speed, { duration: 80, easing: Easing.out(Easing.quad) })
  }, [speed, strength])
  // On the UI thread: a drag keeps JavaScript busy sending keys, which made the key lag behind the finger.
  const lit = useAnimatedStyle(() => ({
    opacity: interpolate(strength.value, [0, 1], [0.7, 1]),
    transform: [{ scale: interpolate(strength.value, [0, 1], [0.92, 1.08]) }],
  }))
  if (!state) return null
  const level = state.speed < 0.34 ? 1 : state.speed < 0.67 ? 2 : 3
  const glyphs = (direction: Direction, color: string, count: number) => {
    const I = chevrons[direction]
    const vertical = direction === 'up' || direction === 'down'
    return Array.from({ length: count }, (_, i) => {
      const offset = (i - (count - 1) / 2) * 5
      return (
        <I
          key={i}
          size={18}
          strokeWidth={2.4}
          color={color}
          style={{
            position: 'absolute',
            left: (SPOT - 18) / 2 + (vertical ? 0 : offset),
            top: (SPOT - 18) / 2 + (vertical ? offset : 0),
          }}
        />
      )
    })
  }
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        right: 18,
        justifyContent: 'center',
      }}
    >
      <Glass radius={26} floating style={{ width: SIZE, height: SIZE }}>
        <View
          style={{
            position: 'absolute',
            left: SIZE / 2 - 3,
            top: SIZE / 2 - 3,
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: state.direction ? c.accent : c.text2,
            opacity: state.direction ? 1 : 0.5,
          }}
        />
        {(Object.keys(keys) as Direction[]).map((direction) => {
          const selected = direction === state.direction
          return selected ? (
            <Reanimated.View
              key={direction}
              style={[
                {
                  position: 'absolute',
                  ...keys[direction],
                  width: SPOT,
                  height: SPOT,
                },
                lit,
              ]}
            >
              {glyphs(direction, c.accent, level)}
            </Reanimated.View>
          ) : (
            <View key={direction} style={{ position: 'absolute', ...keys[direction], width: SPOT, height: SPOT }}>
              {glyphs(direction, c.text2, 1)}
            </View>
          )
        })}
      </Glass>
    </View>
  )
}
