import { useSyncLayout } from '@legendapp/list/react-native'
import { useLayoutEffect, useRef } from 'react'

/**
 * Tells the list a row is in that the row is about to change height, as `shape` (what is open in it) changes. The list
 * then measures the row and places the rows after it in the same commit; left to the row's layout event, they are
 * placed a frame later, and one frame shows the row drawn over the next, or a hole under it. Outside a list it does
 * nothing.
 */
export function useRowResize(shape: unknown) {
  const measure = useSyncLayout()
  const drawn = useRef(shape)
  useLayoutEffect(() => {
    if (Object.is(drawn.current, shape)) return
    drawn.current = shape
    measure()
  }, [shape, measure])
}
