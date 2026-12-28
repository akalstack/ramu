import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { moveInPage } from '../lib/moveInPage'
import { forgetPaneHost, paneHost } from './besideThreads'
import { PANE_MOVED } from './paneShown'

/** Where each mounted pane stands in the window while no chat shows it at its side. */
const homes = new Map<string, HTMLElement>()

/**
 * One mounted pane, drawn into an element of its own that stands here, or in a chat's Threads tab while it is `away`
 * there. Only the element moves, so nothing inside is built again.
 */
export function PaneHome({ pane, away, children }: { pane: string; away: boolean; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const home = slot.current!
    homes.set(pane, home)
    return () => {
      homes.delete(pane)
      // Once it is clear that nothing draws this pane again in the same step, which would need the same element.
      setTimeout(() => homes.has(pane) || forgetPaneHost(pane))
    }
  }, [pane])
  useLayoutEffect(() => {
    if (!away) moveInPage(paneHost(pane), slot.current!)
  }, [pane, away])
  return (
    <>
      <div ref={slot} className="contents" />
      {createPortal(children, paneHost(pane))}
    </>
  )
}

/**
 * Where the open thread's pane stands while its chat is on screen; `App` mounts the pane itself. The pane goes back
 * home before this place leaves the page: taken off the page with it, it would come back with its transcript, files and
 * terminals scrolled to their top.
 */
export function BesideSlot({ pane, visible }: { pane: string; visible: boolean }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!visible) return
    const place = slot.current!
    const host = paneHost(pane)
    moveInPage(host, place)
    window.dispatchEvent(new CustomEvent(PANE_MOVED, { detail: host }))
    return () => {
      const home = homes.get(pane)
      if (home && host.parentElement === place) moveInPage(host, home)
    }
  }, [pane, visible])
  return <div ref={slot} data-beside="" className="relative isolate flex min-h-0 min-w-0 flex-1" />
}
