import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated } from 'react-native'
import { useTheme } from '../theme'

const SIZE = 28
type Mark = { id: number; x: number; y: number }

function Ring({ mark, onDone }: { mark: Mark; onDone(id: number): void }) {
  const { c: theme } = useTheme()
  const faded = useRef(new Animated.Value(1)).current
  useEffect(() => {
    Animated.timing(faded, { toValue: 0, duration: 450, useNativeDriver: true }).start(() => onDone(mark.id))
  }, [faded, mark.id, onDone])
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: mark.x - SIZE / 2,
        top: mark.y - SIZE / 2,
        width: SIZE,
        height: SIZE,
        borderRadius: SIZE / 2,
        borderWidth: 2,
        borderColor: theme.accent,
        opacity: faded,
      }}
    />
  )
}

/** A ring where the person's tap was sent from, so it is seen to have gone before the picture answers. */
export function useTapMarks() {
  const [marks, setMarks] = useState<Mark[]>([])
  const next = useRef(0)
  const mark = useCallback((x: number, y: number) => {
    const id = ++next.current
    setMarks((list) => [...list.slice(-4), { id, x, y }])
  }, [])
  const done = useCallback((id: number) => setMarks((list) => list.filter((entry) => entry.id !== id)), [])
  return { mark, marks: marks.map((entry) => <Ring key={entry.id} mark={entry} onDone={done} />) }
}
