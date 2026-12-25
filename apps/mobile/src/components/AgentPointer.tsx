import {
  POINTER_COLOR,
  POINTER_DOT,
  POINTER_EDGE,
  POINTER_MOVE_MS,
  POINTER_PRESS_MS,
  POINTER_RING,
  type AgentPointer,
  type PicturePoint,
} from '@ramu/shared/agentPointer'
import { useEffect, useLayoutEffect, useState } from 'react'
import { Animated, Easing, View } from 'react-native'
import { useStore } from '../runtime/store'
import { useReducedMotion } from './Motion'

/** Where the agent acts on a screen, as its host says it; null when it does not, or the host is out of reach. */
export function useAgentPointer(host: string, screen: string, active: boolean): AgentPointer | null {
  const { isOnline, subscribe, watch } = useStore()
  const online = isOnline(host)
  const [pointer, setPointer] = useState<AgentPointer | null>(null)
  useEffect(() => {
    if (!active || !online) return
    const off = subscribe(host, (...[channel, payload]) => {
      if (channel === 'agent:pointer' && payload.id === screen) setPointer(payload.pointer)
    })
    const unwatch = watch(host, ['agent:pointer'], { 'agent:pointer': [screen] })
    return () => {
      off()
      unwatch()
      setPointer(null)
    }
  }, [host, screen, active, online, subscribe, watch])
  return pointer
}

const centred = (size: number) => ({
  position: 'absolute' as const,
  left: -size / 2,
  top: -size / 2,
  width: size,
  height: size,
  borderRadius: size / 2,
})

/** The agent's pointer, inside a view exactly as large as the picture. It takes no touches. */
export function AgentPointerLayer({
  pointer,
  size,
}: {
  pointer: AgentPointer | null
  size: { width: number; height: number }
}) {
  const reduced = useReducedMotion()
  // 1 where the pointer came from, 0 in its place: the place itself follows the picture's size with no animation.
  const [away] = useState(() => new Animated.Value(0))
  const [ring] = useState(() => new Animated.Value(0))
  const [shown, setShown] = useState<{ pointer: AgentPointer | null; from: PicturePoint | null }>({
    pointer: null,
    from: null,
  })
  const id = pointer?.id
  if (shown.pointer?.id !== id) setShown({ pointer, from: pointer ? (pointer.from ?? shown.pointer) : null })
  const { from } = shown
  const moves = !reduced && !!from
  const press = !!pointer?.press
  // Each action has its own id, so the same press twice plays twice.
  useLayoutEffect(() => {
    if (id === undefined) return
    away.setValue(moves ? 1 : 0)
    if (moves)
      Animated.timing(away, {
        toValue: 0,
        duration: POINTER_MOVE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    ring.setValue(press ? 1 : 0)
    if (press) Animated.timing(ring, { toValue: 0, duration: POINTER_PRESS_MS, useNativeDriver: true }).start()
  }, [id, moves, press, away, ring])
  if (!pointer) return null
  const start = from ?? pointer
  const slide = (axis: 'x' | 'y', length: number) =>
    away.interpolate({ inputRange: [0, 1], outputRange: [0, (start[axis] - pointer[axis]) * length] })
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ position: 'absolute', left: pointer.x * size.width, top: pointer.y * size.height }}
    >
      <Animated.View
        style={{ transform: [{ translateX: slide('x', size.width) }, { translateY: slide('y', size.height) }] }}
      >
        <Animated.View
          style={{
            ...centred(POINTER_RING),
            borderWidth: POINTER_EDGE,
            borderColor: POINTER_COLOR,
            opacity: ring,
          }}
        />
        {pointer.inPicture ? null : (
          <View
            style={{
              ...centred(POINTER_DOT),
              backgroundColor: POINTER_COLOR,
              borderWidth: POINTER_EDGE,
              borderColor: 'white',
            }}
          />
        )}
      </Animated.View>
    </View>
  )
}
