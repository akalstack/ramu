import { useSyncExternalStore } from 'react'
import {
  validPosition,
  type LivePosition,
  type LiveSurface,
  type LiveSurfaceKind,
  type LiveViewPin,
} from '@ramu/shared/liveView'

const KEY = 'ramu.live-view'
const listeners = new Set<() => void>()
const read = (): LiveViewPin | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as LiveViewPin | null
    if (!saved || typeof saved.hostId !== 'string' || typeof saved.taskId !== 'string') return null
    // A position written by hand or by an older build that no longer reads as one sits in the corner again.
    const { position, ...rest } = saved
    return validPosition(position) ? { ...rest, position } : rest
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

/** Where the view last sat on this device, kept after it closes so the next one opens there. */
const POSITION_KEY = 'ramu.live-view-memory'
// Read each time: the view's own window writes it too.
const savedPosition = (): LivePosition | undefined => {
  try {
    const position = (JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as { position?: unknown } | null)
      ?.position
    return validPosition(position) ? position : undefined
  } catch {
    return undefined
  }
}
const savePosition = (position: LivePosition) => {
  try {
    localStorage.setItem(POSITION_KEY, JSON.stringify({ position }))
  } catch {
    /* The next view opens in the corner. */
  }
}

/** The agent used a surface in a thread: a view the person opened on that thread follows it. Nothing opens by itself. */
export function followLiveUse(hostId: string, taskId: string, used: LiveSurfaceKind) {
  if (pin && pin.hostId === hostId && pin.taskId === taskId && pin.used !== used) write({ ...pin, used })
}

/** Float: the person asks for a live view of this thread. It stays pinned to the thread until closed. */
export const floatLiveView = (hostId: string, taskId: string, pinned?: LiveSurface) => {
  const position = pin?.position ?? savedPosition()
  write({
    hostId,
    taskId,
    ...(pinned ? { pinned } : {}),
    ...(position ? { position } : {}),
    hideFromSharing: pin?.hideFromSharing ?? true,
  })
}
export const closeLiveView = () => write(null)
export const pinLiveSurface = (pinned: LiveSurface | undefined) => {
  if (!pin) return
  const { pinned: _old, ...rest } = pin
  write(pinned ? { ...rest, pinned } : rest)
}
export const placeLiveView = (position: LivePosition) => {
  if (!pin) return
  savePosition(position)
  write({ ...pin, position })
}
export const setLiveWindow = (open: boolean, hideFromSharing = pin?.hideFromSharing ?? true) =>
  pin && write({ ...pin, window: open, hideFromSharing })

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
