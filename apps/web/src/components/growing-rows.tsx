import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'

/** Rows drawn at first, and added each time the end comes near. */
const STEP = 100
/** The next rows are asked for this many before the end, so scrolling does not meet it. */
const AHEAD = 20

/**
 * The first rows of a long list, and more as the person scrolls to them, so a list of thousands opens as fast as a
 * short one. For rows of any height; `VirtualList` is for fixed ones. `reach` is a row that must be there whatever the
 * scroll, such as the selected one. Draw `end` right after the rows.
 */
export function useGrowingRows<T>(items: readonly T[], reach = -1): { shown: readonly T[]; end: ReactNode } {
  const [count, setCount] = useState(STEP)
  const end = useRef<HTMLDivElement>(null)
  if (reach >= count) setCount(reach + AHEAD)
  const more = items.length > count
  useEffect(() => {
    const last = end.current
    if (!more || !last) return
    let early: Element = last
    for (let row = 0; row < AHEAD; row++) early = early.previousElementSibling ?? early
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setCount((shown) => shown + STEP)
    })
    // The last row and the end as well: a jump there can pass the earlier row without ever showing it.
    for (const mark of new Set([early, last.previousElementSibling ?? last, last])) observer.observe(mark)
    return () => observer.disconnect()
  }, [more, count])
  return {
    shown: more ? items.slice(0, count) : items,
    end: more ? <div ref={end} aria-hidden className="h-px flex-none" /> : null,
  }
}

/** `useGrowingRows` for a list drawn inside another's rows, such as a folder in a tree. */
export function GrowingRows<T>({
  items,
  itemKey,
  reach,
  children,
}: {
  items: readonly T[]
  itemKey: (item: T) => string
  /** Whether the list must be drawn as far as this row now. */
  reach?: (item: T) => boolean
  children: (item: T, index: number) => ReactNode
}) {
  const { shown, end } = useGrowingRows(items, reach && items.length > STEP ? items.findIndex(reach) : -1)
  return (
    <>
      {shown.map((item, index) => (
        <Fragment key={itemKey(item)}>{children(item, index)}</Fragment>
      ))}
      {end}
    </>
  )
}
