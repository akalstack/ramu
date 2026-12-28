/** The projects whose Threads tab shows its list now, so the summary beside it does not list the same threads again. */
const shown = new Map<string, number>()
const listeners = new Set<() => void>()
const keyOf = (host: string, chatId: string) => `${host}:${chatId}`

const tell = () => {
  for (const listener of listeners) listener()
}

/** Says the list of a project is on screen until the answer is called. */
export function showThreadList(host: string, chatId: string): () => void {
  const key = keyOf(host, chatId)
  shown.set(key, (shown.get(key) ?? 0) + 1)
  tell()
  return () => {
    const left = shown.get(key)! - 1
    if (left) shown.set(key, left)
    else shown.delete(key)
    tell()
  }
}

export const threadListShown = (host: string, chatId: string) => shown.has(keyOf(host, chatId))

export function watchThreadList(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
