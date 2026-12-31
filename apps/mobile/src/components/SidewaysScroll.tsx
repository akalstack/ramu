import type { ComponentProps, Ref } from 'react'
import { ScrollView, type ScrollViewInstance } from 'react-native'

/**
 * Content wider than the screen, scrolled sideways and exactly as high as it is: code, a table, a diff. Every sideways
 * scroller in the conversation is one of these. React Native's own grows into spare height, and in a box that only fits
 * its content (a message bubble) the layout engine then makes the scroller about twice as high as the row it is in, so
 * the bubble is drawn on over the rows below it.
 */
export function SidewaysScroll({
  ref,
  style,
  ...props
}: Omit<ComponentProps<typeof ScrollView>, 'horizontal'> & { ref?: Ref<ScrollViewInstance> }) {
  return <ScrollView {...props} ref={ref} horizontal style={[{ flexGrow: 0 }, style]} />
}
