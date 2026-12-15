import type { ReactNode } from 'react'
import { Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { TOUCH_TARGET } from '../theme'

/**
 * A row drawn shorter than a finger needs, pressable over the whole touch target: the pressable pads out to it and pulls
 * itself back by as much, so nothing moves. Hit slop cannot do this for a row that fills its parent, which drops touches
 * outside its own bounds. A pressable sibling drawn later still takes what overlaps it, so stacked rows must be taller.
 */
export function TouchRow({
  height,
  style,
  outer,
  children,
  ...press
}: Omit<PressableProps, 'style' | 'children'> & {
  /** The height the row is drawn at. */
  height: number
  style: ViewStyle | ((pressed: boolean) => ViewStyle)
  /** How the row sits in its parent, such as whether it shrinks. */
  outer?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const reach = Math.max(0, Math.ceil((TOUCH_TARGET - height) / 2))
  return (
    <Pressable {...press} style={[{ paddingVertical: reach, marginVertical: -reach }, outer]}>
      {({ pressed }) => <View style={typeof style === 'function' ? style(pressed) : style}>{children}</View>}
    </Pressable>
  )
}
