import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { clampText } from '../runtime/textClamp'
import { T, tap } from './ui'
import { useRowResize } from './useRowResize'

/**
 * Text cut to `lines` lines that opens nothing else: a tap shows the whole of it in place, and another cuts it again.
 * Text that fits takes no tap. A screen reader reads all of it either way.
 */
export function CutText({
  lines = 1,
  children,
  fill,
  style,
  ...props
}: Omit<ComponentProps<typeof T>, 'numberOfLines' | 'onPress'> & {
  lines?: number
  /** Takes the rest of its row. */
  fill?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [measured, setMeasured] = useState<number | null>(null)
  useRowResize(open)
  const { toggle } = clampText(typeof children === 'string' ? children : '', measured, lines, open)
  return (
    <View style={fill ? { flex: 1, minWidth: 0 } : { flexShrink: 1, minWidth: 0 }}>
      {/* Laid out unseen at the same width, since the cut copy cannot say how many lines it would take. */}
      <T
        {...props}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        pointerEvents="none"
        style={[style, { position: 'absolute', left: 0, right: 0, opacity: 0 }]}
        onTextLayout={(event) => setMeasured(event.nativeEvent.lines.length)}
      >
        {children}
      </T>
      <T
        {...props}
        style={style}
        numberOfLines={open ? undefined : lines}
        onPress={
          toggle
            ? () => {
                tap()
                setOpen(!open)
              }
            : undefined
        }
      >
        {children}
      </T>
    </View>
  )
}
