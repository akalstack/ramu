import type { ThreadBoardGroup } from '@ramu/shared/chat/threadBoard'

/** Under which name this device keeps whether a group of a chat's Threads list is open (lib/folds.ts). */
export const groupFold = (group: ThreadBoardGroup, host: string, chatId: string) =>
  `threads-tab-${group}:${host}:${chatId}`

/** How long the thread Next goes to may take to open. */
const OPENS_MS = 5000
let next: { key: string; at: number } | null = null

/** Next goes to this thread, by its `threadKey`: a group folded over it opens, as nothing else makes one do. */
export const nextGoesTo = (key: string) => void (next = { key, at: Date.now() })

/** Whether Next has just gone to this thread, said once. */
export function cameByNext(key: string) {
  if (next?.key !== key) return false
  const recent = Date.now() - next.at < OPENS_MS
  next = null
  return recent
}
