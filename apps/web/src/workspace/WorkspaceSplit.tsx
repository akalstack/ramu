import { cn } from 'cn'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { formerSize, readPaneSize, useLayoutEpoch, useSizeClass, writePaneSize } from './panelLayout'
import { DIVIDER, panelLimits, panelWidth, type PanelContent } from './paneSizes'
import { useHost } from './HostProvider'
import { useHandler } from '../lib/steadyProps'
import { glideColumn, slideIn, slideOut } from './paneMotion'

/** What a double-click on the divider saved before the width was automatic, in percent. */
const FORMER_DEFAULT = 55

/**
 * A stable two-track split: the chat, and the workspace panel at its right. Content never participates in track sizing
 * or panel registration. The panel is as wide as `panelWidth` gives it, until the person drags the divider.
 */
export function WorkspaceSplit({
  id,
  open,
  label,
  content,
  primaryCollapsed = false,
  onClosed,
  primary,
  secondary,
}: {
  id: string
  open: boolean
  label: string
  content: PanelContent
  /** Hides the primary pane and gives the secondary pane the full track while open. */
  primaryCollapsed?: boolean
  /** The secondary pane is out of sight, once it has slid away. */
  onClosed?: () => void
  primary: ReactNode
  secondary: ReactNode
}) {
  const host = useHost().id
  const epoch = useLayoutEpoch()
  // The width both panes divide.
  const [room, setRoom] = useState(0)
  const size = useSizeClass()
  const sizeId = `workspace-v2.${id}`
  // The dragged share, or null for the automatic width, of the size the window has now.
  const [saved, setSaved] = useState({ key: '', share: null as number | null })
  const key = `${host} ${id} ${epoch} ${size}`
  const share = saved.key === key ? saved.share : readPaneSize(sizeId, size, formerSize(sizeId, FORMER_DEFAULT, host))
  if (saved.key !== key) setSaved({ key, share })
  const [dragging, setDragging] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const sash = useRef<HTMLDivElement>(null)
  const settled = useRef({ open, collapsed: primaryCollapsed })
  const drag = useRef<{ right: number; room: number; share: number; moved: boolean } | null>(null)
  // Pointer events can arrive several times per frame; the layout is updated once per frame with the latest position.
  const frame = useRef(0)

  const limits = panelLimits(room)
  const width = panelWidth(room, content, share)
  const percent = (pixels: number) => (room ? (pixels / room) * 100 : 50)
  const actual = percent(width)
  const minimum = percent(limits.min)
  const maximum = percent(limits.max)
  const clamp = (value: number) => Math.max(minimum, Math.min(maximum, value))
  // The width the panel had last, which it slides away with.
  const pixels = useRef(0)

  useLayoutEffect(() => {
    if (open) return
    drag.current = null
    setDragging(false)
  }, [open])
  const closed = useHandler(() => onClosed?.())
  // Runs in the commit that changes the tracks, before paint. The tracks land in one step, so what is inside lays out
  // once; the pane then slides in from its edge, or out over the primary pane at the size it had (see paneMotion).
  useLayoutEffect(() => {
    if (open && !primaryCollapsed) pixels.current = width
    const pane = surface.current
    const was = settled.current
    if (!root.current || !pane || (was.open === open && was.collapsed === primaryCollapsed)) return
    settled.current = { open, collapsed: primaryCollapsed }
    const distance = pixels.current
    pane.removeAttribute('style')
    pane.style.visibility = open ? 'visible' : 'hidden'
    const split = root.current
    split.removeAttribute('data-pane-arriving')
    // The primary pane alone was hidden or shown; the secondary one only grows or shrinks.
    if (was.open === open || was.collapsed || primaryCollapsed || !distance) {
      if (!open) closed()
      return
    }
    glideColumn(open ? distance / 2 : -distance / 2)
    if (open) {
      // Until the pane has arrived, the chat's column still reaches past its new edge and shows there.
      split.setAttribute('data-pane-arriving', '')
      return slideIn([sash.current, pane], { axis: 'x', distance }, () => split.removeAttribute('data-pane-arriving'))
    }
    Object.assign(pane.style, {
      visibility: 'visible',
      position: 'absolute',
      zIndex: '11',
      background: 'var(--surface)',
      insetBlock: '0',
      right: '0',
      width: `${distance}px`,
    })
    slideOut(pane, { axis: 'x', distance }, () => {
      pane.removeAttribute('style')
      pane.style.visibility = 'hidden'
      closed()
    })
  }, [open, primaryCollapsed, width, closed])
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => {
      const next = element.getBoundingClientRect().width - DIVIDER
      // A hidden pane measures nothing and keeps the layout it had.
      if (next > 0) setRoom(next)
    }
    measure()
    const observer = new ResizeObserver(() => flushSync(measure))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const setShare = (next: number | null) => setSaved({ key, share: next })
  const save = (next: number | null) => {
    setShare(next)
    writePaneSize(sizeId, size, next)
  }
  const endDrag = () => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const moved = drag.current
    drag.current = null
    setDragging(false)
    // A press that moved nothing leaves the automatic width automatic.
    if (moved?.moved && open) save(moved.share)
  }
  const collapsed = open && primaryCollapsed
  const first = collapsed ? 0 : open ? 100 - actual : 100
  const gap = open && !collapsed ? `${DIVIDER}px` : '0px'

  return (
    <div
      ref={root}
      data-workspace-split={id}
      data-open={open || undefined}
      data-dragging={dragging || undefined}
      className={cn(
        // Clipped, not hidden, so nothing inside can scroll a pane out of place (see TaskPane).
        'relative grid h-full w-full min-w-0 min-h-0 overflow-clip',
        dragging && 'select-none',
      )}
      style={{
        gridTemplateColumns: `minmax(0, ${first}fr) ${gap} minmax(0, ${100 - first}fr)`,
        gridTemplateRows: 'minmax(0, 1fr)',
      }}
    >
      <div
        className="min-w-0 min-h-0 overflow-clip in-data-pane-arriving:overflow-visible in-data-pane-arriving:[&_.chat-slot]:overflow-visible"
        inert={collapsed}
        aria-hidden={collapsed || undefined}
        style={{ visibility: collapsed ? 'hidden' : 'visible' }}
      >
        {primary}
      </div>
      <div
        ref={sash}
        data-sash-active={dragging || undefined}
        role="separator"
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={Math.round(minimum)}
        aria-valuemax={Math.round(maximum)}
        aria-valuenow={Math.round(actual)}
        aria-hidden={!open || collapsed}
        tabIndex={open && !collapsed ? 0 : -1}
        className="pane-sash relative z-90 cursor-col-resize touch-none bg-[var(--pane-border-color)] outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-3 after:-translate-x-1/2"
        style={{ visibility: open && !collapsed ? 'visible' : 'hidden' }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !open || drag.current || !root.current) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          const rect = root.current.getBoundingClientRect()
          drag.current = { right: rect.right, room: Math.max(0, rect.width - DIVIDER), share: actual, moved: false }
          setDragging(true)
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          const state = drag.current
          if (!state || state.room <= 0 || !open) return
          state.share = clamp(((state.right - event.clientX - DIVIDER / 2) / state.room) * 100)
          state.moved = true
          if (frame.current) return
          frame.current = requestAnimationFrame(() => {
            frame.current = 0
            if (drag.current) setShare(drag.current.share)
          })
        }}
        onPointerUp={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          event.currentTarget.releasePointerCapture(event.pointerId)
          endDrag()
        }}
        onPointerCancel={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
          endDrag()
        }}
        onLostPointerCapture={endDrag}
        // Back to the automatic width.
        onDoubleClick={() => save(null)}
        onKeyDown={(event) => {
          let next: number
          const step = percent(20)
          if (event.key === 'ArrowLeft') next = actual + step
          else if (event.key === 'ArrowRight') next = actual - step
          else if (event.key === 'Home') next = maximum
          else if (event.key === 'End') next = minimum
          else return
          event.preventDefault()
          save(clamp(next))
        }}
      />
      <div
        ref={surface}
        data-panel-surface
        className="min-w-0 min-h-0 overflow-clip in-data-pane-arriving:relative in-data-pane-arriving:z-11 in-data-pane-arriving:bg-surface"
        inert={!open}
        aria-hidden={!open}
        style={{ visibility: open ? 'visible' : 'hidden' }}
      >
        {secondary}
      </div>
    </div>
  )
}
