import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { useLoadingDelay } from '../runtime/useLoadState'
import { T } from './ui'

/**
 * A true first load under the one loading rule (`useLoadState`), as on the desktop: nothing for `LOADING_DELAY_MS`,
 * then one quiet line. It never draws the shape of content that has not arrived, so nothing jumps when it does.
 */
export function LoadingLine({ label, style }: { label?: string; style?: StyleProp<ViewStyle> }) {
  const say = useSay()
  const shown = useLoadingDelay(true)
  if (!shown) return null
  const text = label ?? say('Loading…')
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={text}
      testID="loading-line"
      style={[{ alignItems: 'center', padding: space.m }, style]}
    >
      <T size={font.caption} tone="text2">
        {text}
      </T>
    </View>
  )
}
