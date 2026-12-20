import { useEffect, useState, useSyncExternalStore } from 'react'

/** How long a toast stays on screen: long enough to read; errors and updates a little longer. */
export const TOAST_MS = { info: 6000, success: 5000, input: 9000, error: 10000, update: 12000 } as const

/** How far above the window's bottom edge each open status-bar popover reaches, by popover. */
const panelReach = new Map<string, number>()
let reach: number | null = null
/** The open popovers' names, kept as one string so a snapshot only changes when the set does. */
let openPanels = ''
const panelListeners = new Set<() => void>()

/**
 * Toasts and the status-bar popovers share the bottom-right corner, so toasts stack above whichever open popover
 * reaches highest. `null` closes that popover's claim.
 */
export function setStatusPanelReach(panel: string, fromBottom: number | null) {
  if (fromBottom === null) panelReach.delete(panel)
  else panelReach.set(panel, Math.ceil(fromBottom))
  const next = panelReach.size ? Math.max(...panelReach.values()) : null
  const nextOpen = [...panelReach.keys()].sort().join(' ')
  if (next === reach && nextOpen === openPanels) return
  reach = next
  openPanels = nextOpen
  for (const listener of panelListeners) listener()
}

const subscribePanels = (listener: () => void) => {
  panelListeners.add(listener)
  return () => {
    panelListeners.delete(listener)
  }
}

/** Pixels above the window's bottom edge that toasts must keep clear, or `null` when no status popover is open. */
export function useStatusPanelReach(): number | null {
  return useSyncExternalStore(subscribePanels, () => reach)
}

/**
 * Reports an open status-bar popover's top edge while it is open. Attach the returned ref to the popup; it re-measures
 * after positioning settles and whenever the window resizes.
 */
export function useStatusPanel(panel: string, open: boolean) {
  const [node, setNode] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!open || !node) {
      setStatusPanelReach(panel, null)
      return
    }
    // The popup zooms and slides in, so its own box starts lower than where it settles; the positioner around it
    // already sits at the final place.
    const box = node.parentElement ?? node
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      // Positioning lands a frame after mount, so read on the next one.
      frame = requestAnimationFrame(() => {
        const top = box.getBoundingClientRect().top
        setStatusPanelReach(panel, top > 0 ? window.innerHeight - top : null)
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    node.addEventListener('animationend', measure)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      node.removeEventListener('animationend', measure)
      window.removeEventListener('resize', measure)
      setStatusPanelReach(panel, null)
    }
  }, [panel, open, node])
  return setNode
}
