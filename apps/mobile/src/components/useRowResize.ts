import { useSyncLayout } from '@legendapp/list/react-native'
import { createContext, useContext, useLayoutEffect, useRef } from 'react'

/** The key of the list row what draws is in. */
export const RowKey = createContext<string | undefined>(undefined)

/**
 * Where the control stands that opens and closes part of a row: over that part (`head`), or under it (`foot`), as Show
 * more does. `reveals` is over it too, and brings what it opened into view itself.
 */
export type RowControl = 'head' | 'foot' | 'reveals'

/** Keeps the page where the reader is as a row opens or closes (see `holdRow`); what it returns runs once it has. */
export type HoldRow = (key: string, opens: boolean, control: RowControl) => (() => void) | undefined
export const HoldRowContext = createContext<HoldRow | null>(null)

/**
 * Tells the list a row is in that the row is about to change height, as `shape` (what is open in it) changes. The list
 * then measures the row and places the rows after it in the same commit; left to the row's layout event, they are
 * placed a frame later, and one frame shows the row drawn over the next, or a hole under it. As `open` changes, the page
 * is held where the reader pressed, which `control` says. Outside a list it does nothing.
 */
export function useRowResize(shape: unknown, open = !!shape, control: RowControl = 'head') {
  const measure = useSyncLayout()
  const key = useContext(RowKey)
  const hold = useContext(HoldRowContext)
  const drawn = useRef({ shape, open })
  useLayoutEffect(() => {
    const was = drawn.current
    if (Object.is(was.shape, shape)) return
    drawn.current = { shape, open }
    const held = was.open !== open && key !== undefined ? hold?.(key, open, control) : undefined
    measure()
    held?.()
  }, [shape, open, control, measure, key, hold])
}
