import { useState, type ComponentType, type ReactElement, type ReactNode } from 'react'
import { Platform, ScrollView, UIManager, View, type StyleProp, type ViewStyle } from 'react-native'
import RNCMaskedView from '@react-native-masked-view/masked-view'

// Its class typing predates React 19's JSX types; these are the props it takes.
export const MaskedView = RNCMaskedView as unknown as ComponentType<{ maskElement: ReactElement; children: ReactNode }>
import { rowOverflow } from '../runtime/rowOverflow'
import { useTheme } from '../theme'
import { ChromeScroll } from './Screen'

/** How far the fade at an edge with more reaches into the row. */
const FADE = 28

/**
 * Whether this app binary can mask a view. The row then fades its own pills out, which reads right over any surface,
 * the message box's glass included; without it a strip of the window's colour is laid over the edge instead.
 */
export const canMask = (() => {
  if (Platform.OS === 'web') return false
  try {
    return UIManager.hasViewManagerConfig('RNCMaskedView')
  } catch {
    return false
  }
})()

export const gradientStyle = (gradient: string): ViewStyle =>
  Platform.OS === 'web'
    ? ({ backgroundImage: gradient } as ViewStyle)
    : ({ experimental_backgroundImage: gradient } as ViewStyle)

/** A colour see-through, to fade from: a six-digit one takes a zero alpha so the fade does not pass through grey. */
export const clearOf = (color: string): string => (/^#[0-9a-f]{6}$/i.test(color) ? `${color}00` : 'transparent')

/**
 * A sideways row of pills in floating chrome (see `ChromeScroll`) that says when some are out of sight, as the
 * desktop's tray does: the row fades out at each end that has more, instead of a button over the pills. Without it a
 * pill past the screen's edge looked like the end of the row.
 */
export function OverflowRow({
  children,
  accessibilityLabel,
  style,
  contentContainerStyle,
}: {
  children: ReactNode
  accessibilityLabel: string
  style?: StyleProp<ViewStyle>
  contentContainerStyle?: StyleProp<ViewStyle>
}) {
  const { c } = useTheme()
  const [size, setSize] = useState({ offset: 0, content: 0, viewport: 0 })
  const edges = rowOverflow(size)
  // The window's colour, see-through at the pills' side.
  const clear = clearOf(c.window)
  const fade = (toward: 'before' | 'after') => (
    <View
      testID={`row-fade-${toward}`}
      pointerEvents="none"
      style={[
        { position: 'absolute', top: 0, bottom: 0, width: FADE, [toward === 'after' ? 'right' : 'left']: 0 },
        gradientStyle(`linear-gradient(${toward === 'after' ? 'to right' : 'to left'}, ${clear}, ${c.window})`),
      ]}
    />
  )
  // Opaque where the pills show, clear at an end with more, so they fade into whatever is behind the row.
  const mask = (
    <View testID="row-fade-mask" style={{ flex: 1, flexDirection: 'row' }}>
      {edges.before ? (
        <View style={[{ width: FADE }, gradientStyle('linear-gradient(to right, transparent, black)')]} />
      ) : null}
      <View style={{ flex: 1, backgroundColor: 'black' }} />
      {edges.after ? (
        <View style={[{ width: FADE }, gradientStyle('linear-gradient(to right, black, transparent)')]} />
      ) : null}
    </View>
  )
  const row = (
    <ChromeScroll>
      <ScrollView
        horizontal
        // A tap on a pill acts at once, even while the keyboard is up, instead of only closing the keyboard.
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={accessibilityLabel}
        contentContainerStyle={contentContainerStyle}
        scrollEventThrottle={32}
        onScroll={(event) => {
          const offset = event.nativeEvent.contentOffset.x
          setSize((current) => (current.offset === offset ? current : { ...current, offset }))
        }}
        onContentSizeChange={(content) =>
          setSize((current) => (current.content === content ? current : { ...current, content }))
        }
        onLayout={(event) => {
          const viewport = event.nativeEvent.layout.width
          setSize((current) => (current.viewport === viewport ? current : { ...current, viewport }))
        }}
      >
        {children}
      </ScrollView>
    </ChromeScroll>
  )
  if (canMask)
    return (
      <View style={style}>
        <MaskedView maskElement={mask}>{row}</MaskedView>
      </View>
    )
  return (
    <View style={style}>
      {row}
      {edges.before ? fade('before') : null}
      {edges.after ? fade('after') : null}
    </View>
  )
}
