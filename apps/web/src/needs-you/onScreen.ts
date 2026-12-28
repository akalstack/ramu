import { useLayoutEffect, useSyncExternalStore } from 'react'

/** A conversation the person can see now. Several can stand side by side: a project and a thread opened beside it. */
export interface OnScreen {
  host: string
  taskId: string
  /** The one the window is on; a thread beside it is not. */
  main: boolean
  /** It has its message box, over which the window's Next stands. */
  box: boolean
}

let shown: readonly OnScreen[] = []
const listeners = new Set<() => void>()
const change = (next: readonly OnScreen[]) => {
  shown = next
  for (const listener of listeners) listener()
}

/** Counts a conversation as on screen until the returned function is called. */
export function putOnScreen(conversation: OnScreen): () => void {
  // The main one first, so whatever is said once for the window is said there.
  change([...shown, conversation].sort((a, b) => Number(b.main) - Number(a.main)))
  return () => change(shown.filter((entry) => entry !== conversation))
}

/** Says a pane's conversation is on screen while `seen`: its pane is shown and no panel covers the conversation. */
export function useOnScreen(seen: boolean, { host, taskId, main, box }: OnScreen) {
  useLayoutEffect(() => (seen ? putOnScreen({ host, taskId, main, box }) : undefined), [seen, host, taskId, main, box])
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const read = () => shown
/** The conversations on screen, the main one first. */
export const useConversationsOnScreen = () => useSyncExternalStore(subscribe, read, read)

/** The conversation what concerns the whole window is said in: the main one, else the one still visible. */
export const leadOnScreen = (conversations: readonly OnScreen[]): OnScreen | null =>
  conversations.find((entry) => entry.box) ?? conversations[0] ?? null

/** Whether a conversation is the one that says what concerns its host, so two of one host do not both say it. */
export function useSpeaksForHost(host: string, taskId: string | undefined): boolean {
  const first = leadOnScreen(useConversationsOnScreen().filter((entry) => entry.host === host))
  return !first || !taskId || first.taskId === taskId
}
