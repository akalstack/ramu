import { useSyncExternalStore } from 'react'
import { deviceStorage } from '../deviceStorage'

/** A thread by the host that runs it, which may be another one than its chat's. */
export interface ThreadPlace {
  host: string
  taskId: string
}

/** The chats left longest ago go first past this many. */
const MOST = 200

const keyOf = (host: string, chatId: string) => `${host}:${chatId}`

/** What each chat has open beside one of its lists, remembered on this device; none shows the list. */
export function besidePlaces<T>(
  /** One entry for every chat's choice, as the device keeps a bounded number of entries. */
  entry: string,
) {
  let read: { raw: string | null; places: Record<string, T> } = { raw: null, places: {} }
  const places = () => {
    const raw = deviceStorage.getItem(entry)
    if (raw !== read.raw) {
      let saved: unknown
      try {
        saved = JSON.parse(raw ?? '{}')
      } catch {
        // A damaged entry starts over: every chat shows its list.
      }
      read = { raw, places: saved && typeof saved === 'object' ? (saved as Record<string, T>) : {} }
    }
    return read.places
  }
  const get = (host: string, chatId: string): T | null => places()[keyOf(host, chatId)] ?? null
  const set = (host: string, chatId: string, place: T | null) => {
    const key = keyOf(host, chatId)
    const { [key]: held, ...others } = places()
    if (JSON.stringify(held ?? null) === JSON.stringify(place)) return
    const kept = Object.entries(others).slice(1 - MOST)
    deviceStorage.setItem(entry, JSON.stringify(Object.fromEntries(place ? [...kept, [key, place]] : kept)))
  }
  const use = (host: string, chatId: string | null): T | null =>
    useSyncExternalStore(
      (listener) => deviceStorage.subscribe((changed) => changed === entry && listener()),
      () => (chatId ? get(host, chatId) : null),
    )
  return { get, set, use }
}

const threads = besidePlaces<ThreadPlace>('ramu.beside-threads')
/** The thread open beside a chat, or null while its Threads tab shows the list. */
export const besideThread = threads.get
/** Opens a thread beside a chat, remembered on this device; null goes back to the list. */
export const setBesideThread = (host: string, chatId: string, thread: ThreadPlace | null) =>
  threads.set(host, chatId, thread && { host: thread.host, taskId: thread.taskId })
export const useBesideThread = threads.use

/** The thread the person sees beside the chat on screen, which is read as much as one that fills the window. */
let shown: ThreadPlace | null = null
const listeners = new Set<() => void>()

export function setShownBeside(next: ThreadPlace | null) {
  if (shown?.host === next?.host && shown?.taskId === next?.taskId) return
  shown = next
  for (const listener of listeners) listener()
}

export function useShownBeside(): ThreadPlace | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => shown,
  )
}

/** The thread the person just opened, whose message box takes the keyboard once; one restored with its chat does not. */
let opened: string | null = null
export const markOpenedBeside = (thread: ThreadPlace) => void (opened = keyOf(thread.host, thread.taskId))
export function takeOpenedBeside(thread: ThreadPlace): boolean {
  if (opened !== keyOf(thread.host, thread.taskId)) return false
  opened = null
  return true
}

/**
 * The element each mounted pane is drawn into. It moves between the window and the side of a chat, so a thread opened
 * full size keeps its terminals, editors and unsent text instead of being built again.
 */
const paneHosts = new Map<string, HTMLDivElement>()
export const paneKey = (host: string, workspace: string) => `${host}\n${workspace}`
export function paneHost(key: string): HTMLDivElement {
  const held = paneHosts.get(key)
  if (held) return held
  const element = document.createElement('div')
  element.style.display = 'contents'
  paneHosts.set(key, element)
  return element
}
/** Lets go of a closed pane's element. React listens for every event on it, so one kept per thread ever opened adds up. */
export const forgetPaneHost = (key: string) => void paneHosts.delete(key)

/** Where each mounted header of a thread beside its chat leaves room for the chat's list to put its switcher. */
const switchSlots = new Map<string, HTMLElement>()
const slotListeners = new Set<() => void>()
export function setSwitchSlot(thread: ThreadPlace, element: HTMLElement | null) {
  const key = keyOf(thread.host, thread.taskId)
  if (element) switchSlots.set(key, element)
  else switchSlots.delete(key)
  for (const listener of slotListeners) listener()
}
/** The room in the open thread's header, by `host:taskId`. */
export function useSwitchSlot(thread: string | null): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      slotListeners.add(listener)
      return () => {
        slotListeners.delete(listener)
      }
    },
    () => (thread ? (switchSlots.get(thread) ?? null) : null),
  )
}

/** What Esc closes before it leaves the thread: a panel over its conversation, or the thread beside a chat. */
const covers = new Map<() => boolean, boolean>()
/** `beside` ones are asked first, as they stand inside the chat's own panel. `close` says whether it closed anything. */
export function onEscapeCover(close: () => boolean, beside: boolean): () => void {
  covers.set(close, beside)
  return () => void covers.delete(close)
}
export const closeEscapeCover = () =>
  [...covers].sort(([, a], [, b]) => Number(b) - Number(a)).some(([close]) => close())
