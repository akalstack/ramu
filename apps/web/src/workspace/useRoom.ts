import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useHandler } from '../lib/steadyProps'
import { besideRoom, DIVIDER, hasRoom, type PanelContent } from './panelWidth'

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
 * Whether the sidebar folds so that the chat and an open panel (`content`, null while none is beside the chat) both
 * fit. Judged as the panel opens and the window resizes, not while the sidebar itself is dragged.
 */
export function useSidebarGivesRoom(content: PanelContent | null, sidebarWidth: number): boolean {
  const judge = (had?: boolean) =>
    content === null || hasRoom(had, window.innerWidth - DIVIDER - sidebarWidth, besideRoom(content))
  const [state, setState] = useState(() => ({ content, fits: judge() }))
  const current = state.content === content ? state : { content, fits: judge() }
  if (current !== state) setState(current)
  const onResize = useHandler(() =>
    setState((was) => {
      const fits = judge(was.fits)
      return fits === was.fits ? was : { content, fits }
    }),
  )
  useEffect(() => {
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [onResize])
  return !current.fits
}
