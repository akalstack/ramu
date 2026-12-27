import { useState } from 'react'
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native'

/**
 * The width the sheet gives its React Native content. Hosted content is first laid out before the
 * sheet reports its size, and text measured then stays on one unwrapped line; a definite width wraps
 * it. Starts at the window width (a phone sheet's width) and follows the host once it lays out.
 */
export function useHostedWidth() {
  const window = useWindowDimensions().width
  const [measured, setMeasured] = useState<number>()
  const [height, setHeight] = useState<number>()
  return {
    width: measured ?? window,
    onLayout: (event: LayoutChangeEvent) => {
      const next = Math.round(event.nativeEvent.layout.width)
      if (next > 0) setMeasured((current) => (current === next ? current : next))
    },
    /** The content's own height, for a sheet as tall as it; undefined until it is laid out. */
    height,
    onContentLayout: (event: LayoutChangeEvent) => {
      const next = Math.ceil(event.nativeEvent.layout.height)
      if (next > 0) setHeight(next)
    },
  }
}
