import { useSyncExternalStore } from 'react'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type { useWorkspace } from '../workspace/workspace'

type Workspace = Pick<ReturnType<typeof useWorkspace>, 'taskUi' | 'workspaceOf' | 'activateView' | 'openView'>

/** What a browser pane should show next: a tab of this thread, or a fresh one. Read once when the pane next looks. */
const wanted = new Map<string, string>()
export const NEW_TAB = 'new'
export const takeWantedTab = (viewId: string): string | undefined => {
  const tab = wanted.get(viewId)
  wanted.delete(viewId)
  return tab
}
const listeners = new Set<() => void>()
/** Asks the pane to show a tab of this thread (or a fresh one) the next time it looks. */
export function requestBrowserTab(viewId: string, tab: string) {
  wanted.set(viewId, tab)
  for (const listener of listeners) listener()
}
export const onWantedTab = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * The workspace has one Browser pane, shared by its chats like the terminal: each chat sees only its own tabs in it.
 * Opening a tab or a new page shows that pane and selects the tab, rather than adding another pane.
 */
export function openBrowser(
  ws: Workspace,
  taskId: string,
  tab?: (Pick<BrowserTabInfo, 'id'> & { url?: string }) | typeof NEW_TAB,
) {
  const existing = ws.taskUi[ws.workspaceOf(taskId)]?.views.find((view) => view.kind === 'browser')
  if (!existing) {
    if (tab && tab !== NEW_TAB) ws.openView(taskId, { kind: 'browser', tabId: tab.id, url: tab.url })
    else ws.openView(taskId, { kind: 'browser' })
    return
  }
  ws.activateView(taskId, existing.id)
  if (tab) requestBrowserTab(existing.id, tab === NEW_TAB ? NEW_TAB : tab.id)
  else for (const listener of listeners) listener()
}

/** Tabs an agent asked the person to look at, by host and thread, until the person opens them. */
const presented = new Map<string, string>()
const presentedListeners = new Set<() => void>()
const threadKey = (hostId: string, threadId: string) => `${hostId}:${threadId}`
const announce = () => {
  for (const listener of presentedListeners) listener()
}

/**
 * An agent asked the person to look at a page (a result to review, a sign-in to finish). The page never opens by
 * itself, so the person stays in the conversation: the thread's Browser chip says a page is ready, with Open.
 */
export function presentBrowser(tab: Pick<BrowserTabInfo, 'id' | 'hostId' | 'threadId'>) {
  presented.set(threadKey(tab.hostId, tab.threadId), tab.id)
  announce()
}

/** The person opened the thread's browser, so the page the agent asked them to look at has been seen. */
export function seenPresented(hostId: string, threadId: string) {
  if (presented.delete(threadKey(hostId, threadId))) announce()
}

/** The tab the agent last asked the person to look at in this thread, if they have not opened it yet. */
export const usePresentedTab = (hostId: string, threadId: string | undefined) =>
  useSyncExternalStore(
    (listener) => {
      presentedListeners.add(listener)
      return () => void presentedListeners.delete(listener)
    },
    () => (threadId ? presented.get(threadKey(hostId, threadId)) : undefined),
  )
