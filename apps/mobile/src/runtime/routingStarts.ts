import { useSyncExternalStore } from 'react'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import type { ThreadArrival } from './navigation'
import { STANDALONE, type Chat } from './types'

/** A message sent from New thread before the phone knows where it runs: its repository is being chosen. */
export interface RoutingStart {
  id: string
  computerId: string
  text: string
  status: string
  sentAt: number
  attachments?: string[]
  /** Its row's name when the message is only files. */
  fallbackTitle?: string
  /** What it became; the page showing it opens that in its own place. */
  opened?: { chatId: string; arrival: ThreadArrival }
}

let starts: readonly RoutingStart[] = []
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const write = (next: readonly RoutingStart[]) => {
  starts = next
  listeners.forEach((listener) => listener())
}

/**
 * Held outside New thread, so a message sent there lists at once, and its row brings the page back, until the thread
 * itself is there. The page that shows it opens the thread; with none on screen nothing moves.
 */
export const routingStarts = {
  all: () => starts,
  get: (id: string | null | undefined) => (id ? starts.find((start) => start.id === id) : undefined),
  add: (start: RoutingStart) => write([...starts, start]),
  update: (id: string, part: Partial<RoutingStart>) =>
    write(starts.map((start) => (start.id === id ? { ...start, ...part } : start))),
  delete: (id: string) => write(starts.filter((start) => start.id !== id)),
}

export const useRoutingStarts = () => useSyncExternalStore(subscribe, routingStarts.all, routingStarts.all)
export const useRoutingStart = (id: string | null | undefined) => {
  const read = () => routingStarts.get(id)
  return useSyncExternalStore(subscribe, read, read)
}

const PREFIX = 'routing:'
export const routingStartId = () => `${PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
/** Whether a listed row stands for a message whose repository is still being chosen, which New thread shows. */
export const isRoutingStart = (chatId: string) => chatId.startsWith(PREFIX)

/** The rows of those still on their way, for the lists that draw threads. */
export const routingRows = (from: readonly RoutingStart[]): Chat[] =>
  from
    .filter((start) => !start.opened)
    .map((start) => ({
      id: start.id,
      taskId: '',
      sessionId: null,
      computerId: start.computerId,
      projectId: STANDALONE,
      title: start.text.split('\n')[0]!.slice(0, 60) || (start.fallbackTitle ?? ''),
      mode: 'current',
      workspaceId: null,
      status: 'idle',
      createdAt: start.sentAt,
      lastActiveAt: start.sentAt,
      pinnedAt: null,
      provider: DEFAULT_AGENT_SETTINGS.provider,
      model: '',
      effort: '',
      preview: '',
      items: [],
      queue: [],
      goal: null,
      branch: '',
      pending: true,
    }))
