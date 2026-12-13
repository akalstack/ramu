import type { ReactNode } from 'react'
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { Trash2 } from '../icons'
import { useTheme } from '../theme'
import { tap } from './ui'

/**
 * A row the person can swipe left to remove. The finger moves it 1:1 and a short swipe springs back; past the
 * threshold it opens on its red end and is removed. The row's own remove button stays for anyone who does not swipe.
 */
export function SwipeToRemove({
  children,
  label,
  enabled = true,
  onRemove,
}: {
  children: ReactNode
  /** What a screen reader says the swipe does. */
  label: string
  enabled?: boolean
  onRemove: () => void
}) {
  const { c } = useTheme()
  return (
    <ReanimatedSwipeable
      enabled={enabled}
      friction={1}
      rightThreshold={56}
      overshootRight={false}
      onSwipeableOpen={() => {
        tap()
        onRemove()
      }}
      renderRightActions={(progress) => <RemoveAction progress={progress} label={label} color={c.bad} />}
    >
      {children}
    </ReanimatedSwipeable>
  )
}

/**
 * The red end the swipe uncovers. The row over it is see-through (the message box is glass), so it shows only as far as
 * the row has moved, instead of tinting the row at rest.
 */
function RemoveAction({ progress, label, color }: { progress: SharedValue<number>; label: string; color: string }) {
  const shown = useAnimatedStyle(() => ({ opacity: Math.min(1, progress.value) }))
  return (
    <Animated.View
      accessibilityLabel={label}
      style={[
        {
          width: 72,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 999,
          backgroundColor: color,
        },
        shown,
      ]}
    >
      <Trash2 size={16} color="#fff" strokeWidth={1.8} />
    </Animated.View>
  )
}
