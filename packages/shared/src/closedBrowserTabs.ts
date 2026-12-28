import type { BrowserTabInfo } from '@ramu/shared/types/browser'

/** What reopening a closed tab needs: its page and the profile its sign-ins came from. */
export interface ClosedBrowserTab {
  url: string
  profileId: string
  title?: string
  faviconUrl?: string
}

const PER_THREAD = 10
const THREADS = 50
// Kept in memory for the app's life only: a page address can carry a session token, so it is never written to storage.
const closed = new Map<string, ClosedBrowserTab[]>()
const key = (hostId: string, threadId: string) => JSON.stringify([hostId, threadId])

/** Remembers tabs a person closed in a thread's browser, newest last, so the most recent can be opened again. */
export function rememberClosedTabs(hostId: string, threadId: string, tabs: readonly BrowserTabInfo[]) {
  const pages = tabs
    .filter((tab) => /^https?:/i.test(tab.url))
    .map((tab): ClosedBrowserTab => ({
      url: tab.url,
      profileId: tab.profileId,
      ...(tab.title ? { title: tab.title } : {}),
      ...(tab.faviconUrl ? { faviconUrl: tab.faviconUrl } : {}),
    }))
  if (!pages.length) return
  const id = key(hostId, threadId)
  const stack = [...(closed.get(id) ?? []), ...pages].slice(-PER_THREAD)
  // Re-inserting moves the thread to the end, so the least recently closed-in thread is the one forgotten.
  closed.delete(id)
  closed.set(id, stack)
  for (const old of closed.keys()) {
    if (closed.size <= THREADS) break
    closed.delete(old)
  }
}

/** The tab closed most recently in this thread, removed from the list, or nothing when none is left. */
export function takeClosedTab(hostId: string, threadId: string): ClosedBrowserTab | undefined {
  const id = key(hostId, threadId)
  const stack = closed.get(id)
  const page = stack?.pop()
  if (stack && !stack.length) closed.delete(id)
  return page
}

/** The tabs closed in this thread, newest last. */
export const closedTabs = (hostId: string, threadId: string): readonly ClosedBrowserTab[] =>
  closed.get(key(hostId, threadId)) ?? []

export function hasClosedTab(hostId: string, threadId: string): boolean {
  return !!closed.get(key(hostId, threadId))?.length
}
