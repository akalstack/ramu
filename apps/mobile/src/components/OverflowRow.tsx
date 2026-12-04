import { useRef, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native'
import { ChevronLeft, ChevronRight } from '../icons'
import { useSay } from '../i18n'
import { rowOverflow, rowStep } from '../runtime/rowOverflow'
import { radius, space, useTheme } from '../theme'
import { ChromeScroll } from './Screen'
import { tap } from './ui'

/**
 * A sideways row of pills in floating chrome (see `ChromeScroll`) that says when some are out of sight: a round arrow sits at each end that has more, and a
 * tap on it scrolls that way. Without it a pill past the screen's edge looked like the end of the row.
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
  const say = useSay()
  const scroll = useRef<ScrollViewInstance>(null)
  const [size, setSize] = useState({ offset: 0, content: 0, viewport: 0 })
  const edges = rowOverflow(size)
  const hint = (toward: 'before' | 'after') => {
    const Icon = toward === 'after' ? ChevronRight : ChevronLeft
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={toward === 'after' ? say('Show more activity') : say('Show earlier activity')}
        hitSlop={6}
        onPress={() => {
          tap()
          scroll.current?.scrollTo({ x: rowStep(size, toward), animated: true })
        }}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          [toward === 'after' ? 'right' : 'left']: space.xs,
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c.raised,
            borderWidth: 1,
            borderColor: c.lineStrong,
          }}
        >
          <Icon size={14} color={c.soft} />
        </View>
      </Pressable>
    )
  }
  return (
    <View style={style}>
      <ChromeScroll>
        <ScrollView
          ref={scroll}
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
      {edges.before ? hint('before') : null}
      {edges.after ? hint('after') : null}
    </View>
  )
}
