import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { ConversationAction } from '@ramu/shared/chat/threadMenu'

/**
 * What the thread's menu asks of the thread on screen. The menu opens from a list row as well as from the thread's
 * title, so an action that needs the conversation is asked for here and runs once that conversation is on screen.
 */
export type ThreadScreenAction =
  Exclude<ConversationAction, 'copy-branch' | 'tool-calls'> | 'schedule' | 'details' | 'threads' | 'files'
type Handlers = Partial<Record<ThreadScreenAction, () => void>>

/** A thread that has not come up this long after it was asked is given up on, so nothing opens out of the blue. */
const WAIT_MS = 15_000

const screens = new Map<string, Set<{ current: Handlers }>>()
let asked: { taskId: string; action: ThreadScreenAction; until: number } | null = null

/** Runs an action in a thread that is on screen, or once the thread being opened can take it. */
export function askThread(taskId: string, action: ThreadScreenAction): void {
  asked = { taskId, action, until: Date.now() + WAIT_MS }
  answer(taskId, false)
}

function answer(taskId: string, opening: boolean) {
  if (asked?.taskId !== taskId) return
  const { action, until } = asked
  for (const handlers of screens.get(taskId) ?? []) {
    const run = handlers.current[action]
    if (!run) continue
    asked = null
    if (Date.now() > until) return
    // A thread that just came up puts the cursor in its message box as it draws; what was asked for comes after that.
    if (opening) requestAnimationFrame(() => requestAnimationFrame(() => (handlers.current[action] ?? run)()))
    else run()
    return
  }
}

/** Registers what the thread on screen can do now; an action left out waits until it can. */
export function useThreadScreen(taskId: string | undefined, handlers: Handlers): void {
  const latest = useRef(handlers)
  useEffect(() => {
    if (!taskId) return
    const registered = screens.get(taskId) ?? new Set()
    screens.set(taskId, registered.add(latest))
    return () => {
      registered.delete(latest)
      if (!registered.size) screens.delete(taskId)
    }
  }, [taskId])
  useEffect(() => {
    latest.current = handlers
    if (taskId) answer(taskId, true)
  })
}

let heading: { taskId: string; text: string } | null = null
const listeners = new Set<() => void>()
const setHeading = (next: typeof heading) => {
  heading = next
  listeners.forEach((listener) => listener())
}

/** Publishes the conversation's facts (agent, cost), shown as one quiet heading over the menu on its title. */
export function usePublishedHeading(taskId: string | undefined, text: string): void {
  useEffect(() => {
    if (!taskId || !text) return
    setHeading({ taskId, text })
    return () => {
      if (heading?.taskId === taskId) setHeading(null)
    }
  }, [taskId, text])
}

export const useThreadHeading = (taskId: string): string | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => (heading?.taskId === taskId ? heading.text : null),
  )
