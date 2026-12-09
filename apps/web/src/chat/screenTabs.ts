import { useSyncExternalStore } from 'react'
import type { ViewDescriptor } from '@ramu/shared/types'
import type { ViewInput } from '../workspace/workspaceModel'

/** One of a thread's screens: its computer or its test device. */
export type ThreadScreen = Extract<ViewDescriptor, { kind: 'screen' }>['screen']

/** Opens the thread's computer or test device as a tab beside it, or brings its open tab forward. */
export function openScreen(
  ws: { openView(taskId: string, view: ViewInput): void },
  taskId: string,
  screen: ThreadScreen,
) {
  ws.openView(taskId, { kind: 'screen', screen })
}

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const announce = () => {
  for (const listener of listeners) listener()
}
const key = (hostId: string, taskId: string, screen: ThreadScreen) => `${hostId}:${taskId}:${screen}`

const showing = new Set<string>()

/** The screen's tab is on screen; the tray's small picture of the same screen pauses until the returned undo. */
export function showScreen(hostId: string, taskId: string, screen: ThreadScreen): () => void {
  const id = key(hostId, taskId, screen)
  showing.add(id)
  announce()
  return () => {
    showing.delete(id)
    announce()
  }
}

export const useScreenShowing = (hostId: string, taskId: string, screen: ThreadScreen) =>
  useSyncExternalStore(subscribe, () => showing.has(key(hostId, taskId, screen)))

const deviceNames = new Map<string, string>()

/** The test device's model as last read, so its tab names it even while the tab is not reading. */
export function rememberDeviceName(hostId: string, taskId: string, name: string | undefined) {
  const id = key(hostId, taskId, 'device')
  if (deviceNames.get(id) === name) return
  if (name) deviceNames.set(id, name)
  else deviceNames.delete(id)
  announce()
}

export const useDeviceName = (hostId: string, taskId: string) =>
  useSyncExternalStore(subscribe, () => deviceNames.get(key(hostId, taskId, 'device')))
