import type { WaitingThread } from './needsYouOrder'

/** Something on screen that waits on the person: a started thread's card, or a form being answered. */
export interface AskOnScreen {
  /** The thread that asks (`askKey`), when it is not the one the transcript belongs to. */
  thread?: string
  /** It has choices, fields or buttons to press, which nothing may float over. */
  form: boolean
}

export const askKey = (thread: { host: string; taskId: string }) => `${thread.host}:${thread.taskId}`

let shown: readonly AskOnScreen[] = []
const listeners = new Set<() => void>()
const change = (next: readonly AskOnScreen[]) => {
  shown = next
  for (const listener of listeners) listener()
}

/** Counts an ask as on screen until the returned function is called. */
export function putAskOnScreen(ask: AskOnScreen): () => void {
  change([...shown, ask])
  return () => change(shown.filter((entry) => entry !== ask))
}

export function subscribeAsksOnScreen(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const asksOnScreen = () => shown

/** Whether the floating Next gives way: the person already sees what it leads to, or it would cover an answer. */
export const nextGivesWay = (asks: readonly AskOnScreen[], next: Pick<WaitingThread, 'host' | 'taskId'> | null) =>
  asks.some((ask) => ask.form || (!!next && ask.thread === askKey(next)))
