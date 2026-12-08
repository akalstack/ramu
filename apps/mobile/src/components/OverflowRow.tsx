import { useState, type ReactNode } from 'react'
import { Platform, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native'
import { rowOverflow } from '../runtime/rowOverflow'
import { useTheme } from '../theme'
import { ChromeScroll } from './Screen'

/** How far the fade at an edge with more reaches into the row. */
const FADE = 28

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
  // The window's colour, see-through at the pills' side: a six-digit colour takes a zero alpha so the fade does not
  // pass through grey.
  const clear = /^#[0-9a-f]{6}$/i.test(c.window) ? `${c.window}00` : 'transparent'
  const fade = (toward: 'before' | 'after') => {
    const gradient = `linear-gradient(${toward === 'after' ? 'to right' : 'to left'}, ${clear}, ${c.window})`
    return (
      <View
        testID={`row-fade-${toward}`}
        pointerEvents="none"
        style={[
          { position: 'absolute', top: 0, bottom: 0, width: FADE, [toward === 'after' ? 'right' : 'left']: 0 },
          Platform.OS === 'web'
            ? ({ backgroundImage: gradient } as ViewStyle)
            : ({ experimental_backgroundImage: gradient } as ViewStyle),
        ]}
      />
    )
  }
  return (
    <View style={style}>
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
      {edges.before ? fade('before') : null}
      {edges.after ? fade('after') : null}
    </View>
  )
}
