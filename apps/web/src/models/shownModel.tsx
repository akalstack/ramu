import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AgentSettings } from '@ramu/shared/types'
import { useHost } from '../workspace/HostProvider'

/** The model the message box on screen will send with, for the status bar's plan meter. */
type ShownModel = Pick<AgentSettings, 'provider' | 'model' | 'accountId'> & { hostId: string }

let shown: ShownModel | null = null
const listeners = new Set<() => void>()
const show = (next: ShownModel | null) => {
  shown = next
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const snapshot = () => shown

export const useShownModel = (): ShownModel | null => useSyncExternalStore(subscribe, snapshot, snapshot)

/**
 * Put beside a message box's controls: their model is the one on show while they are on screen. Hidden panes keep their
 * message boxes mounted, so being mounted says nothing.
 */
export function ReportShownModel({ settings }: { settings: AgentSettings }) {
  const { id: hostId } = useHost()
  const { provider, model, accountId } = settings
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!visible) return
    const own = { hostId, provider, model, accountId }
    show(own)
    return () => {
      if (shown === own) show(null)
    }
  }, [hostId, provider, model, accountId, visible])
  return <span ref={ref} aria-hidden="true" className="pointer-events-none absolute size-px opacity-0" />
}
