import type { ViewDescriptor } from '@ramu/shared/types'

export type ChatTab = Extract<ViewDescriptor, { kind: 'agent' }>

/** One conversation a pane has mounted, and the thread it belongs to. */
export interface KeptChat {
  taskId: string
  view: ChatTab
}

/** How many threads of one checkout keep their conversation ready, the one on screen included. */
const KEPT_THREADS = 4

/**
 * The conversations a pane keeps mounted. Threads that share a checkout share a pane, and drawing a long transcript
 * again was most of what going back to one of them took, so the last few stay as they were left. Each keeps its place
 * in the list, since moving a mounted conversation in the page would lose its scroll place; the threads left longest
 * ago go first, so what stays in memory is bounded.
 */
export function keepChats(
  kept: { chats: KeptChat[]; recent: string[] },
  taskId: string,
  views: readonly ChatTab[],
  isOpen: (chat: KeptChat) => boolean,
): { chats: KeptChat[]; recent: string[] } {
  const recent =
    kept.recent[0] === taskId
      ? kept.recent
      : [taskId, ...kept.recent.filter((id) => id !== taskId)].slice(0, KEPT_THREADS)
  const open = new Map(views.map((view) => [view.id, view]))
  const chats = kept.chats.flatMap((chat) => {
    if (chat.taskId !== taskId) return recent.includes(chat.taskId) && isOpen(chat) ? [chat] : []
    const view = open.get(chat.view.id)
    open.delete(chat.view.id)
    return view ? [view === chat.view ? chat : { taskId, view }] : []
  })
  for (const view of open.values()) chats.push({ taskId, view })
  const same = chats.length === kept.chats.length && chats.every((chat, index) => chat === kept.chats[index])
  return same && recent === kept.recent ? kept : { chats: same ? kept.chats : chats, recent }
}
