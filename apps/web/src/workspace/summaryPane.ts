import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore, type UIEvent } from 'react'
import { deviceStorage } from '../deviceStorage'
import { useHost } from './HostProvider'
import type { ThreadPlace } from './besideThreads'

/**
 * Where a conversation's summary has a place now: a `column` beside the conversation while the workspace panel is closed
 * and both fit, a card `over` it beside an open panel, in a narrow window and in a thread open beside its project, or
 * `none` where a panel covers the conversation or it is a narrow one beside its project; its button then opens a popover.
 */
export type SummaryPlace = 'column' | 'over' | 'none'

/**
 * Whether a conversation's summary is open. The column is one choice for whatever fills the window, not saved, and
 * waits while there is no place for it: it never becomes a card over the messages by itself. A card or popover the
 * person opened does become the column once that has a place.
 *
 * A project and the thread open beside it are both on screen, so what belongs to one of them is kept by its host and
 * id. The card of the thread beside a project is a choice of its own, saved on this device and closed at first.
 */
const SIDE_KEY = 'ramu.beside-summary'

/** The project a thread stands beside, below that thread's pane; null for whatever fills the window. */
export const BesideChat = createContext<ThreadPlace | null>(null)

let column = false
let card = false
let popovers: ReadonlySet<string> = new Set()
const places = new Map<string, SummaryPlace>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  const stop = deviceStorage.subscribe((key) => key === SIDE_KEY && listener())
  return () => {
    listeners.delete(listener)
    stop()
  }
}

function setPopover(key: string, open: boolean) {
  if (popovers.has(key) === open) return
  const next = new Set(popovers)
  if (open) next.add(key)
  else next.delete(key)
  popovers = next
  changed()
}

const placeOf = (key: string): SummaryPlace => places.get(key) ?? 'over'
const columnWanted = () => column || card
const cardWanted = (side: boolean) => (side ? deviceStorage.getItem(SIDE_KEY) === '1' : card)
const isOpen = (key: string, side: boolean) => {
  const place = placeOf(key)
  return place === 'none' ? popovers.has(key) : place === 'column' ? columnWanted() : cardWanted(side)
}

function setOpen(key: string, side: boolean, open: boolean) {
  if (isOpen(key, side) === open) return
  const place = placeOf(key)
  if (place === 'none') return setPopover(key, open)
  if (side) deviceStorage.setItem(SIDE_KEY, open ? '1' : '0')
  else {
    if (place === 'column') column = open
    card = place === 'over' && open
  }
  changed()
}

/** The one name of a conversation's summary: its slots, its button and what is open of it. */
export const summaryKey = (host: string, taskId: string) => `${host}:${taskId}`
export const useSummaryKey = (taskId: string | undefined) => summaryKey(useHost().id, taskId ?? '')

/** The summary's button of one conversation, wherever its title bar is. */
export const summaryButton = (key: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-summary-button]')].find(
    (button) => button.dataset.summaryButton === key,
  )

/** Opens and closes one conversation's summary; the same functions on every render. */
export function useSummaryActions(taskId: string | undefined) {
  const key = useSummaryKey(taskId)
  const side = !!useContext(BesideChat)
  return useMemo(
    () => ({
      key,
      /** Opens the summary where this conversation has a place for it, or closes it there. */
      setOpen: (open: boolean) => setOpen(key, side, open),
      /** Closes it only where it is a popover: the panel under that is about to show what a row opened. */
      closePopover: () => setPopover(key, false),
    }),
    [key, side],
  )
}

/** What the pane of a conversation shows of its summary, wherever that has its place. */
export function useSummaryWanted() {
  const side = !!useContext(BesideChat)
  return {
    column: useSyncExternalStore(subscribe, columnWanted),
    over: useSyncExternalStore(subscribe, () => cardWanted(side)),
  }
}

/** Where one conversation's summary has its place, and whether it is open there. */
export function useSummaryOpen(taskId: string | undefined) {
  const key = useSummaryKey(taskId)
  const side = !!useContext(BesideChat)
  return {
    place: useSyncExternalStore(subscribe, () => placeOf(key)),
    open: useSyncExternalStore(subscribe, () => isOpen(key, side)),
  }
}

/** Whether the conversation is out of sight or too narrow for the card; what that says is then over the title's menu. */
export function useChatCovered(taskId: string | undefined): boolean {
  const key = useSummaryKey(taskId)
  return useSyncExternalStore(subscribe, () => placeOf(key) === 'none')
}

/** Said by the pane of a conversation on screen (`shown`), which knows where its summary has a place. */
export function useSummaryPlace(taskId: string, place: SummaryPlace, shown: boolean) {
  const key = useSummaryKey(taskId)
  const side = !!useContext(BesideChat)
  useLayoutEffect(() => {
    if (!shown) return
    places.set(key, place)
    // What the person opened over the messages or the panel goes along to the next place; the column only waits.
    if (!side && place !== 'none') {
      const open = card || popovers.has(key)
      if (place === 'column') column ||= open
      card = place === 'over' && open
    }
    if (place !== 'none') setPopover(key, false)
    changed()
  }, [key, place, shown, side])
  useLayoutEffect(() => {
    if (!shown) return
    return () => {
      places.delete(key)
      setPopover(key, false)
      changed()
    }
  }, [key, shown])
}

/** How far the summary of the conversation in the window, and of the thread beside it, was scrolled last. */
const scrolled: Partial<Record<'main' | 'side', { key: string; top: number }>> = {}

/** Keeps the summary's scroll as it moves between its column and what floats. */
export function useSummaryScroll(taskId: string) {
  const key = useSummaryKey(taskId)
  const side = useContext(BesideChat) ? 'side' : 'main'
  return useMemo(() => {
    let observer: ResizeObserver | undefined
    return {
      onScroll: (event: UIEvent<HTMLElement>) => {
        scrolled[side] = { key, top: event.currentTarget.scrollTop }
      },
      ref: (element: HTMLElement | null) => {
        observer?.disconnect()
        const last = scrolled[side]
        if (!element?.firstElementChild || last?.key !== key || typeof ResizeObserver === 'undefined') return
        // The chat adds its rows after the summary is there, so its height is known only when it is laid out.
        observer = new ResizeObserver(() => {
          observer?.disconnect()
          element.scrollTop = last.top
        })
        observer.observe(element.firstElementChild)
      },
    }
  }, [key, side])
}
