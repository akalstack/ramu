import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useHandler } from '../lib/steadyProps'
import { hasRoom, sidebarWidth, type PanelContent } from './paneSizes'

/**
 * Whether the element `ref` is put on is at least `limit` wide, with some slack before it changes back (`hasRoom`).
 * It renders only when the answer changes, and in the frame the width changed, so the old layout never shows in it.
 */
export function useRoom(limit: number) {
  const [room, setRoom] = useState(true)
  const seen = useRef<{ width: number; limit: number; room?: boolean }>({ width: 0, limit })
  const observer = useRef<ResizeObserver | null>(null)
  const judge = useCallback(() => {
    const now = seen.current
    // A hidden element measures nothing; it keeps the answer it had.
    if (!now.width) return
    const next = hasRoom(now.room, now.width, now.limit)
    if (next === now.room) return
    now.room = next
    setRoom(next)
  }, [])
  useLayoutEffect(() => {
    if (seen.current.limit === limit) return
    seen.current.limit = limit
    judge()
  }, [limit, judge])
  const ref = useCallback(
    (element: HTMLElement | null) => {
      observer.current?.disconnect()
      if (!element || typeof ResizeObserver === 'undefined') return
      seen.current.width = element.clientWidth
      judge()
      observer.current = new ResizeObserver(() => {
        seen.current.width = element.clientWidth
        flushSync(judge)
      })
      observer.current.observe(element)
    },
    [judge],
  )
  return [room, ref] as const
}

/**
 * The sidebar's width in this window and whether it folds, so that the chat and an open panel (`content`, null while
 * none is beside the chat) both fit. It renders only when the answer changes.
 */
export function useSidebarRoom(content: PanelContent | null, chosen: number | null) {
  const judge = (had?: boolean) => sidebarWidth(window.innerWidth, content, chosen, had)
  const [state, setState] = useState(() => ({ content, chosen, ...judge() }))
  let current = state
  if (state.content !== content || state.chosen !== chosen) {
    // Opening a panel judges afresh; a new width of the sidebar's own does not fold it.
    current = { content, chosen, ...judge(state.content === content ? state.fits : undefined) }
    setState(current)
  }
  const onResize = useHandler(() =>
    setState((was) => {
      const next = judge(was.fits)
      return next.fits === was.fits && next.width === was.width && next.max === was.max ? was : { ...was, ...next }
    }),
  )
  useEffect(() => {
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [onResize])
  return current
}
