import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AgentSettings } from '@ramu/shared/types'
import { useSectionActive } from '../navigation/SectionLayout'
import { useHost } from '../workspace/HostProvider'
import { usePaneShown } from '../workspace/paneShown'
import { BesideChat } from '../workspace/summaryPane'

/** The model a message box on screen will send with, for the status bar's plan meter. */
export type ShownModel = Pick<AgentSettings, 'provider' | 'model' | 'accountId'> & {
  hostId: string
  /** The message box of the thread open beside a project. */
  beside: boolean
}

/** One entry for each message box on screen, so one that goes away leaves the others as they were. */
const boxes = new Map<object, ShownModel>()
let shown: readonly ShownModel[] = []
const listeners = new Set<() => void>()
const wordsOf = (model: ShownModel) =>
  JSON.stringify([model.hostId, model.provider, model.accountId ?? '', model.model ?? ''])
/** The main pane first, then by what is shown and never by when it came, so the order cannot tell what was used last. */
const publish = () => {
  shown = [...boxes.values()].sort(
    (a, b) => Number(a.beside) - Number(b.beside) || (wordsOf(a) < wordsOf(b) ? -1 : wordsOf(a) > wordsOf(b) ? 1 : 0),
  )
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const snapshot = () => shown

/** The models of every message box on screen: the main pane's first, then those of the thread beside it. */
export const useShownModels = (): readonly ShownModel[] => useSyncExternalStore(subscribe, snapshot, snapshot)

/**
 * Put beside a message box's controls: their model is on show while the box is on screen. Hidden panes keep their
 * message boxes mounted, so being mounted says nothing; a box scrolled out of a pane that is open still counts.
 */
export function ReportShownModel({ settings }: { settings: AgentSettings }) {
  const { id: hostId } = useHost()
  const { provider, model, accountId } = settings
  const beside = !!useContext(BesideChat)
  const paneShown = usePaneShown()
  const sectionActive = useSectionActive()
  const ref = useRef<HTMLSpanElement>(null)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    if (!ref.current) return
    if (typeof ResizeObserver === 'undefined') return setDrawn(true)
    const observer = new ResizeObserver(([entry]) => setDrawn(!!entry?.contentRect.width))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  const visible = drawn && paneShown && sectionActive
  useEffect(() => {
    if (!visible) return
    const box = {}
    boxes.set(box, { hostId, provider, model, accountId, beside })
    publish()
    return () => {
      boxes.delete(box)
      publish()
    }
  }, [hostId, provider, model, accountId, beside, visible])
  return <span ref={ref} aria-hidden="true" className="pointer-events-none absolute size-px opacity-0" />
}
