import { useEffect, useSyncExternalStore } from 'react'
import type { LivePosition, LiveSurface, LiveSurfaceKind, LiveViewPin } from '@ramu/shared/liveView'

const KEY = 'ramu.live-view'
const listeners = new Set<() => void>()
const read = (): LiveViewPin | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as LiveViewPin | null
  } catch {
    return null
  }
}
let pin = read()
const write = (next: LiveViewPin | null) => {
  pin = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    /* The view still works for this session. */
  }
  for (const listener of listeners) listener()
}

/** What outlives a closed view: where it sat, and the request each thread's view was closed on, newest last. */
const MEMORY_KEY = 'ramu.live-view-memory'
const MAX_CLOSED = 50
interface Memory {
  position?: LivePosition
  closed: [thread: string, request: string][]
}
const threadKey = (hostId: string, taskId: string) => `${hostId}:${taskId}`
// Read each time: the view's own window writes it too.
const readMemory = (): Memory => {
  try {
    const saved = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? 'null') as Memory | null
    return Array.isArray(saved?.closed) ? saved : { closed: [] }
  } catch {
    return { closed: [] }
  }
}
const writeMemory = (memory: Memory) => {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify({ ...memory, closed: memory.closed.slice(-MAX_CLOSED) }))
  } catch {
    /* A view closed now may open by itself again after a restart. */
  }
}

/** Surfaces already on screen in this window (the browser pane, an open viewer), counted. */
const onScreen = new Map<string, number>()
const surfaceKey = (hostId: string, taskId: string, kind: LiveSurfaceKind) => `${kind}:${threadKey(hostId, taskId)}`

/** Says a surface is on screen, so Float neither opens by itself over it nor stays once it had. */
export function useSurfaceOnScreen(hostId: string, taskId: string, kind: LiveSurfaceKind, shown: boolean) {
  useEffect(() => {
    if (!shown) return
    const key = surfaceKey(hostId, taskId, kind)
    onScreen.set(key, (onScreen.get(key) ?? 0) + 1)
    if (pin?.auto && pin.hostId === hostId && pin.taskId === taskId && pin.used === kind) retireLiveView()
    return () => {
      const left = (onScreen.get(key) ?? 1) - 1
      if (left) onScreen.set(key, left)
      else onScreen.delete(key)
    }
  }, [hostId, taskId, kind, shown])
}

/**
 * The agent used a surface in the thread on screen. An open view for that thread follows it; otherwise one opens by
 * itself, unless the surface is already on screen, the person has their own view of another thread, or they closed
 * this thread's since their last message (`request`).
 */
export function showLiveUse(hostId: string, taskId: string, used: LiveSurfaceKind, request: string) {
  if (pin && pin.hostId === hostId && pin.taskId === taskId) {
    if (pin.used !== used || pin.request !== request) write({ ...pin, used, request })
    return
  }
  if (pin && !pin.auto) return
  if (onScreen.has(surfaceKey(hostId, taskId, used))) return
  const memory = readMemory()
  if (memory.closed.some(([thread, on]) => thread === threadKey(hostId, taskId) && on === request)) return
  const position = pin?.position ?? memory.position
  write({
    hostId,
    taskId,
    used,
    request,
    auto: true,
    ...(position ? { position } : {}),
    hideFromSharing: pin?.hideFromSharing ?? true,
  })
}

/** Keeps the open view on the thread's latest message, so closing it is remembered against the right one. */
export function noteLiveRequest(hostId: string, taskId: string, request: string) {
  if (pin && pin.hostId === hostId && pin.taskId === taskId && pin.request !== request) write({ ...pin, request })
}

/** Takes away a view that opened by itself, once it has nothing to say. It may open again at the next use. */
export const retireLiveView = () => {
  if (pin?.auto) write(null)
}

/** What the person did with the view makes it theirs: it stays until they close it. */
const keep = ({ auto: _auto, ...rest }: LiveViewPin): LiveViewPin => rest

/** Float: the person asks for a live view of this thread. It stays pinned to the thread until closed. */
export const floatLiveView = (hostId: string, taskId: string, pinned?: LiveSurface) =>
  write({
    hostId,
    taskId,
    ...(pinned ? { pinned } : {}),
    ...((pin?.position ?? readMemory().position) ? { position: pin?.position ?? readMemory().position } : {}),
    ...(pin?.request && pin.hostId === hostId && pin.taskId === taskId ? { request: pin.request } : {}),
    hideFromSharing: pin?.hideFromSharing ?? true,
  })
/** The person closed it: it opens by itself for this thread again only after their next message. */
export const closeLiveView = () => {
  if (pin) {
    const thread = threadKey(pin.hostId, pin.taskId)
    const memory = readMemory()
    writeMemory({
      ...memory,
      closed: [...memory.closed.filter(([entry]) => entry !== thread), [thread, pin.request ?? '']],
    })
  }
  write(null)
}
export const pinLiveSurface = (pinned: LiveSurface | undefined) => {
  if (!pin) return
  const { pinned: _old, ...rest } = keep(pin)
  write(pinned ? { ...rest, pinned } : rest)
}
export const placeLiveView = (position: LivePosition) => {
  if (!pin) return
  writeMemory({ ...readMemory(), position })
  write({ ...keep(pin), position })
}
export const setLiveWindow = (open: boolean, hideFromSharing = pin?.hideFromSharing ?? true) =>
  pin && write({ ...keep(pin), window: open, hideFromSharing })

// The live view window and the main window share this pin: a change in one shows in the other.
globalThis.window?.addEventListener('storage', (event) => {
  if (event.key !== KEY) return
  pin = read()
  for (const listener of listeners) listener()
})

export const useLiveViewPin = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => pin,
  )
