import { useWindowDimensions } from 'react-native'
import { TEXT_SCALE, useTheme } from '../theme'

/** How much larger than usual the person reads: the phone's own text size with Ramu's. */
export function useReadingScale(): number {
  const { fontScale } = useWindowDimensions()
  const { textSize } = useTheme()
  return fontScale * TEXT_SCALE[textSize]
}
