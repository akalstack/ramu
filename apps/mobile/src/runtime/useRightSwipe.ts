import { Platform } from 'react-native'
import { useNavigation, useRoute } from 'expo-router'

/** The strip along the left edge that iOS before 26 and Android go back from. */
export const BACK_EDGE = 24

/**
 * Who a swipe to the right belongs to on this screen. From iOS 26 a screen opened from another goes back from anywhere
 * on it, so there it is `back` and rows must not take it. Elsewhere it is the row's, less the back edge on such a screen.
 */
export function useRightSwipe(): 'row' | 'row-past-edge' | 'back' {
  const { key } = useRoute()
  const opened =
    (useNavigation()
      .getState()
      ?.routes.findIndex((route) => route.key === key) ?? 0) > 0
  if (!opened) return 'row'
  return Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26 ? 'back' : 'row-past-edge'
}
