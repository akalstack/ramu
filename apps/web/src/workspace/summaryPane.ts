import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { deviceStorage } from '../deviceStorage'
import { useHost } from './HostProvider'
import type { ThreadPlace } from './besideThreads'

/**
 * Whether a conversation's summary is open. It is a card at the top right of the conversation, which makes room for it
 * while the workspace panel is closed (`SUMMARY_ROOM_CSS`). Beside an open panel, in a narrow chat and in a thread open
 * beside its project, it lies over the messages and nothing under it moves. It stays until the person closes it,
 * whatever the workspace panel does. Where a conversation has no place for the card, because a panel covers it or it is
 * a narrow one beside its project, the summary's button opens it as a popover.
 *
 * A project and the thread open beside it are both on screen, so what belongs to one of them is kept by its host and
 * id. The card is one choice for whatever fills the window, not saved, and one for the thread beside a project, saved
 * on this device and closed at first.
 */
const SIDE_KEY = 'ramu.beside-summary'

/** The project a thread stands beside, below that thread's pane; null for whatever fills the window. */
export const BesideChat = createContext<ThreadPlace | null>(null)

let card = false
let popovers: ReadonlySet<string> = new Set()
let covered: ReadonlySet<string> = new Set()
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

function having(held: ReadonlySet<string>, key: string, there: boolean): ReadonlySet<string> {
  if (held.has(key) === there) return held
  const next = new Set(held)
  if (there) next.add(key)
  else next.delete(key)
  return next
}

function setPopover(key: string, open: boolean) {
  const next = having(popovers, key, open)
  if (next === popovers) return
  popovers = next
  changed()
}

const cardOpen = (side: boolean) => (side ? deviceStorage.getItem(SIDE_KEY) === '1' : card)

function setOpen(key: string, side: boolean, open: boolean) {
  if (covered.has(key)) return setPopover(key, open)
  if (cardOpen(side) === open) return
  if (side) deviceStorage.setItem(SIDE_KEY, open ? '1' : '0')
  else card = open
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

/** Whether the card is wanted over the conversation, and whether the popover is open in its place. */
export function useSummaryOpen(taskId: string | undefined) {
  const key = useSummaryKey(taskId)
  const side = !!useContext(BesideChat)
  return {
    card: useSyncExternalStore(subscribe, () => cardOpen(side)),
    popover: useSyncExternalStore(subscribe, () => popovers.has(key)),
  }
}

/** Whether the conversation has no place for the card; what that says is then over the title's menu. */
export function useChatCovered(taskId: string | undefined): boolean {
  const key = useSummaryKey(taskId)
  return useSyncExternalStore(subscribe, () => covered.has(key))
}

/** Said by the pane of a conversation on screen (`shown`), which knows whether the card has a place there. */
export function useCoverChat(taskId: string, isCovered: boolean, shown: boolean) {
  const key = useSummaryKey(taskId)
  useLayoutEffect(() => {
    if (!shown) return
    covered = having(covered, key, isCovered)
    changed()
    return () => {
      covered = having(covered, key, false)
      popovers = having(popovers, key, false)
      changed()
    }
  }, [key, isCovered, shown])
}
