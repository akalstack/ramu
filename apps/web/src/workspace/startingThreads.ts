import { useSyncExternalStore } from 'react'
import type { AgentSettings, Attachment, MessageOrigin } from '@ramu/shared/types'

/** A thread created from the New thread box whose agent is still starting: the first message, and what is happening now. */
export interface StartingThread {
  text: string
  /** Who wrote it, when the person did not. */
  from?: MessageOrigin
  attachments: Attachment[]
  /** When it was sent, so its day label is the one its turn will carry. */
  sentAt: number
  /** Already translated. */
  status: string
  /** What the thread starts on, shown in its message box until the thread's own settings load. */
  settings: AgentSettings
  /** The id the message is sent under, which names its row once the host has it. */
  messageId?: string
  /** While its files are on their way: stops the start, to change the message or to drop it. */
  back?: { edit: () => void; cancel: () => void }
}

const starting = new Map<string, StartingThread>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Threads the New thread box has created and opened while their agent starts, so the thread view shows the first message where it
 * will stay, from the moment it opens until the host's copy of it arrives.
 */
export const startingThreads = {
  get: (taskId: string) => starting.get(taskId),
  set(taskId: string, thread: StartingThread) {
    starting.set(taskId, thread)
    emit()
  },
  /** What the start is doing now; nothing once the thread has left the list. */
  status(taskId: string, status: string) {
    const thread = starting.get(taskId)
    if (!thread || thread.status === status) return
    starting.set(taskId, { ...thread, status })
    emit()
  },
  delete(taskId: string) {
    if (starting.delete(taskId)) emit()
  },
}

export function useStartingThread(taskId: string): StartingThread | undefined {
  return useSyncExternalStore(subscribe, () => startingThreads.get(taskId))
}

/** A message sent from New thread before the host has made its thread, while a project is chosen and the thread made. */
export interface SendingThread extends StartingThread {
  title: string
  /** The project the New thread box was on, to come back to it. */
  projectId?: string
}

const sending = new Map<string, SendingThread>()

/**
 * The send in progress on each host's New thread box, held outside the box so the sidebar lists it from the moment it
 * is sent and the box shows it again when the person comes back while it is still starting.
 */
export const sendingThreads = {
  get: (hostId: string) => sending.get(hostId),
  set(hostId: string, thread: SendingThread) {
    sending.set(hostId, thread)
    emit()
  },
  delete(hostId: string) {
    if (sending.delete(hostId)) emit()
  },
}

export function useSendingThread(hostId: string): SendingThread | undefined {
  const read = () => sendingThreads.get(hostId)
  return useSyncExternalStore(subscribe, read, read)
}
