import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { clampText } from '../runtime/textClamp'
import { space } from '../theme'
import { ShowMore } from './ShowMore'
import { T } from './ui'
import { useRowResize } from './useRowResize'

/**
 * Long plain text (a goal's objective, why it stands where it does) held to `lines` lines, selectable, with its line
 * breaks kept and Show more / Show less under it only when lines are hidden. It opens in place and only on a tap.
 */
export function ClampedText({
  text,
  lines = 6,
  ...props
}: Omit<ComponentProps<typeof T>, 'children' | 'numberOfLines'> & { text: string; lines?: number }) {
  const [open, setOpen] = useState(false)
  useRowResize(open, open, 'foot')
  const [measured, setMeasured] = useState<number | null>(null)
  const { cut, toggle } = clampText(text, measured, lines, open)
  return (
    <View>
      {/* The whole text laid out unseen at the same width counts its lines, which the clamped copy cannot report. */}
      <T
        {...props}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        pointerEvents="none"
        style={[props.style, { position: 'absolute', left: 0, right: 0, opacity: 0 }]}
        onTextLayout={(event) => setMeasured(event.nativeEvent.lines.length)}
      >
        {text}
      </T>
      <T {...props} selectable numberOfLines={cut ? lines : undefined}>
        {text}
      </T>
      {toggle ? (
        <View style={{ paddingTop: space.xs }}>
          <ShowMore open={open} onToggle={() => setOpen((value) => !value)} />
        </View>
      ) : null}
    </View>
  )
}
