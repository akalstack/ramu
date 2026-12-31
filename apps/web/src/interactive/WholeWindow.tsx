import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { moveInPage } from '../lib/moveInPage'
import { openOverlays } from '../views/browserOverlay'

/**
 * Lets what it holds cover the whole window while `open`, and stand in its own place otherwise. Inside the app any
 * panel around it may hold it back or be drawn over it, so its element moves out of the app to the page itself, below
 * the menus, dialogs and notices that open there. `moveBefore` keeps a live frame running through both moves. The place
 * it left keeps its size, so nothing around it scrolls, and the app behind it takes no clicks, keys or focus.
 */
export function WholeWindow({
  open,
  onClose,
  className,
  children,
}: {
  open: boolean
  onClose(): void
  /** The margins of what it holds, which the empty place keeps. */
  className: string
  children: ReactNode
}) {
  const [stand] = useState(() => {
    const element = document.createElement('div')
    element.className = 'contents'
    return element
  })
  const place = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  // Read while it still stands in its place: once it covers the window, that size is gone.
  const size = useRef<number | null>(null)
  if (!open) size.current = null
  else size.current ??= (stand.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
  useLayoutEffect(() => {
    const home = place.current!
    if (!open) {
      moveInPage(stand, home)
      home.style.cssText = ''
      return
    }
    const app = document.getElementById('root')
    home.style.cssText = `display:block;height:${size.current}px`
    stand.dataset.wholeWindow = ''
    moveInPage(stand, document.body)
    app?.setAttribute('inert', '')
    const key = (event: KeyboardEvent) => {
      // A menu or dialog over it closes first.
      if (event.key !== 'Escape' || openOverlays(document, stand).length) return
      event.preventDefault()
      event.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      app?.removeAttribute('inert')
      delete stand.dataset.wholeWindow
    }
  }, [open, stand])
  useLayoutEffect(() => () => stand.remove(), [stand])
  return (
    <>
      <div ref={place} className={`contents ${className}`} />
      {createPortal(children, stand)}
      {open &&
        createPortal(<div aria-hidden className="fixed inset-0 z-39 bg-black/50" onClick={onClose} />, document.body)}
    </>
  )
}
