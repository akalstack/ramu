import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  mayClosePeek,
  mayOpenPeek,
  nextPeekPhase,
  PEEK_ANIMATION_MS,
  PEEK_CLOSE_DELAY_MS,
  PEEK_OPEN_DELAY_MS,
  type PeekPhase,
} from './peekRules'

const HOLDING =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]:not([hidden] *), [data-popup-open]'

/**
 * With the sidebar hidden, resting the pointer on the window's left edge slides the sidebar in over the page
 * (the page does not move). `children` is the sidebar itself, mounted only while the peek shows.
 */
export function SidebarPeek({
  enabled,
  width,
  locationKey,
  children,
}: {
  /** False when the sidebar is docked or the window is too narrow for it. */
  enabled: boolean
  width: number
  /** Changes when the person navigates, which puts the panel away. */
  locationKey: string
  children: ReactNode
}) {
  const [phase, setPhase] = useState<PeekPhase>('closed')
  const panel = useRef<HTMLDivElement>(null)
  const inside = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const clear = () => window.clearTimeout(timer.current)

  const close = useCallback(() => {
    clear()
    setPhase((p) => nextPeekPhase(p, 'close'))
    timer.current = window.setTimeout(() => setPhase((p) => nextPeekPhase(p, 'finished')), PEEK_ANIMATION_MS)
  }, [])

  const scheduleClose = useCallback(() => {
    clear()
    timer.current = window.setTimeout(function check() {
      const held = !!document.querySelector(HOLDING) || !!panel.current?.querySelector('[aria-grabbed="true"]')
      if (mayClosePeek({ pointerInside: inside.current, menuOpen: held, dragging: false })) close()
      else if (!inside.current) timer.current = window.setTimeout(check, PEEK_CLOSE_DELAY_MS)
    }, PEEK_CLOSE_DELAY_MS)
  }, [close])

  useEffect(() => {
    if (!enabled) {
      clear()
      setPhase((p) => nextPeekPhase(p, 'dock'))
    }
  }, [enabled])
  // Navigating (an item was chosen) puts it away.
  useEffect(() => {
    if (panel.current) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the location changes
  }, [locationKey])
  useEffect(() => {
    if (phase !== 'open') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector(HOLDING)) close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [phase, close])
  useEffect(() => clear, [])

  if (!enabled) return null
  return (
    <>
      {phase === 'closed' && (
        <div
          aria-hidden
          className="absolute left-0 bottom-0 z-30 w-[7px] top-[var(--titlebar-h)]"
          onPointerEnter={(event) => {
            if (!mayOpenPeek({ enabled, pointerType: event.pointerType, buttons: event.buttons })) return
            clear()
            timer.current = window.setTimeout(() => setPhase((p) => nextPeekPhase(p, 'open')), PEEK_OPEN_DELAY_MS)
          }}
          onPointerLeave={clear}
        />
      )}
      {phase !== 'closed' && (
        <div
          ref={panel}
          data-state={phase}
          className="sidebar-peek absolute left-2 bottom-2 z-40 flex flex-col overflow-hidden rounded-(--radius-m) border border-line bg-surface [--sidebar:var(--surface)] [box-shadow:0_12px_40px_rgba(0,0,0,0.28)] top-[var(--titlebar-h)]"
          style={{ width }}
          onPointerEnter={() => {
            inside.current = true
            clear()
            setPhase((p) => nextPeekPhase(p, 'open'))
          }}
          onPointerLeave={() => {
            inside.current = false
            scheduleClose()
          }}
        >
          {children}
        </div>
      )}
    </>
  )
}
