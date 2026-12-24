import { useCallback, useRef, useState } from 'react'

/** The width of the element `ref` is put on; `initial` until it is measured. */
export function useElementWidth(initial: number) {
  const [width, setWidth] = useState(initial)
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect()
    if (!element || typeof ResizeObserver === 'undefined') return
    observer.current = new ResizeObserver(([entry]) => {
      const next = entry?.contentRect.width ?? 0
      // A hidden element measures nothing; it keeps what it had.
      if (next) setWidth(next)
    })
    observer.current.observe(element)
  }, [])
  return [width, ref] as const
}
