import { Image, StyleSheet, View } from 'react-native'
import { useTheme } from '.'

const RESIZE = { cover: 'cover', contain: 'contain', tile: 'repeat' } as const

/**
 * The theme's phone background, drawn once behind every page: the picture, blurred, then tinted toward the window
 * color. Pages paint their see-through layer over it, so text keeps the contrast the theme was checked for.
 */
export function ThemeBackground() {
  const { backdrop } = useTheme()
  if (!backdrop) return null
  const { backdrop: drawn, uri, window } = backdrop
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode={RESIZE[drawn.fit]} blurRadius={drawn.blur} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: window, opacity: drawn.dim }]} />
    </View>
  )
}
