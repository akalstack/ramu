import { useCallback, useEffect, useRef, useState } from 'react'
import { keepInFrame, zoomTo, type ImageView, type Size } from './imageView'

export const FITTED: ImageView = { scale: 1, x: 0, y: 0 }
const MAX_ZOOM = 4

/** The view after one wheel step over a live picture, or null when the wheel is meant for the screen itself. */
export function wheelView(
  view: ImageView,
  wheel: { ctrlKey: boolean; deltaX: number; deltaY: number },
  at: { x: number; y: number },
  frame: Size,
  pans: boolean,
): ImageView | null {
  // A trackpad pinch arrives as a wheel with Control held, as does Control or Command and scroll.
  if (wheel.ctrlKey) {
    const scale = Math.max(1, Math.min(MAX_ZOOM, view.scale * Math.exp(-wheel.deltaY * 0.01)))
    return keepInFrame(zoomTo(view, scale, at), frame, frame)
  }
  if (!pans || view.scale <= 1) return null
  return keepInFrame({ ...view, x: view.x - wheel.deltaX, y: view.y - wheel.deltaY }, frame, frame)
}

/**
 * Zooming into a live screen or page in this window only: a pinch magnifies where the pointer is, and nothing is sent
 * to the host. `attach` goes on an untransformed box around the picture, `style` on the layer inside it.
 */
export function useScreenZoom(pans: boolean) {
  const [view, setView] = useState<ImageView>(FITTED)
  const panning = useRef(pans)
  panning.current = pans
  const node = useRef<HTMLDivElement | null>(null)
  const listener = useRef((event: WheelEvent) => {
    const box = node.current?.getBoundingClientRect()
    if (!box) return
    const at = { x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 }
    setView((previous) => {
      const next = wheelView(previous, event, at, box, panning.current)
      return next ?? previous
    })
    if (event.ctrlKey || (panning.current && node.current?.dataset.zoomed)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }).current
  const attach = useCallback(
    (next: HTMLDivElement | null) => {
      node.current?.removeEventListener('wheel', listener)
      node.current = next
      next?.addEventListener('wheel', listener, { passive: false })
    },
    [listener],
  )
  useEffect(() => () => attach(null), [attach])
  const zoomed = view.scale > 1
  return {
    attach,
    zoomed,
    style: zoomed ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` } : undefined,
    reset: useCallback(() => setView(FITTED), []),
  }
}

const TAP_MARK_MS = 450

/** A ring where the person's click or tap was sent from, so it is seen to have gone before the picture answers. */
export function useTapMarks() {
  const [marks, setMarks] = useState<{ id: number; x: number; y: number }[]>([])
  const next = useRef(0)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer)
    },
    [],
  )
  const mark = useCallback((event: { clientX: number; clientY: number }, frame: Element | null) => {
    const box = frame?.getBoundingClientRect()
    if (!box) return
    const id = ++next.current
    setMarks((list) => [...list.slice(-4), { id, x: event.clientX - box.left, y: event.clientY - box.top }])
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      setMarks((list) => list.filter((entry) => entry.id !== id))
    }, TAP_MARK_MS)
    timers.current.add(timer)
  }, [])
  return {
    mark,
    marks: marks.map((entry) => (
      <span
        key={entry.id}
        aria-hidden
        className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-primary/25 animate-[ping_450ms_ease-out_forwards] motion-reduce:animate-none"
        style={{ left: entry.x, top: entry.y }}
      />
    )),
  }
}
