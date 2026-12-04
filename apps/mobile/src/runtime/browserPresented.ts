import { useSyncExternalStore } from 'react'
import type { TranscriptItem } from './types'

const PRESENT = /(?:^|__)browser_present$/
const OPEN = /(?:^|__)browser_open$/

/**
 * The agent's call in its current reply that asked the person to look at a page: `browser_present`, or a page it opened
 * in the foreground. The transcript carries it for either browser engine; the desktop's own browser announces a
 * presented page only inside the desktop app. An earlier reply's call is left out, so a page from before the person's
 * last message, perhaps already looked at on another device, is not offered again.
 */
export function presentedCall(items: readonly TranscriptItem[]): string | undefined {
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]!
    if (item.kind === 'user') return undefined
    const tools = item.kind === 'tool' ? [item] : item.kind === 'tools' ? item.tools : []
    const call = tools.findLast(
      (tool) =>
        tool.status === 'completed' &&
        (PRESENT.test(tool.source.name) || (OPEN.test(tool.source.name) && /foreground/.test(tool.input ?? ''))),
    )
    if (call) return call.id
  }
  return undefined
}

/** Pages a host announced as presented, by host and thread, as a mark that changes with each announcement. */
const announced = new Map<string, string>()
/** The marks the person has seen by opening the thread's browser. */
const seen = new Map<string, readonly string[]>()
const listeners = new Set<() => void>()
let version = 0
const threadKey = (host: string, task: string) => `${host}:${task}`
const notify = () => {
  version++
  for (const listener of listeners) listener()
}
const marks = (host: string, task: string, call: string | undefined) =>
  [announced.get(threadKey(host, task)), call].filter((mark): mark is string => !!mark)

/** A host said its agent presented a page in this thread (a helper's call, which the thread's transcript lacks). */
export function notePresented(host: string, task: string) {
  announced.set(threadKey(host, task), `event:${version + 1}`)
  notify()
}

/** The person opened the thread's browser, so what the agent asked them to look at has been seen. */
export function seenPresented(host: string, task: string, items: readonly TranscriptItem[]) {
  const current = marks(host, task, presentedCall(items))
  if (!current.length) return
  seen.set(threadKey(host, task), current)
  notify()
}

/** Whether the agent asked the person to look at a page in this thread that they have not opened since. */
export function pagePresented(host: string, task: string, items: readonly TranscriptItem[]): boolean {
  const looked = seen.get(threadKey(host, task)) ?? []
  return marks(host, task, presentedCall(items)).some((mark) => !looked.includes(mark))
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** {@link pagePresented}, redrawn when a host announces a page or the person opens the browser. */
export function usePagePresented(host: string, task: string | undefined, items: readonly TranscriptItem[]): boolean {
  // Only the version is stored; the answer is worked out from it and the transcript on each draw.
  useSyncExternalStore(subscribe, () => version)
  return !!task && pagePresented(host, task, items)
}
