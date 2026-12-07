// Where opening a thread puts the person: the rail section and its list show where they came from, the center shows
// the thread, and the header offers the way back (a breadcrumb) or to its home (Show in). Desktop and phone place
// threads by these same rules.

/**
 * Where a thread was opened from. `none` is an entry point with no place of its own: a notification, a link, the
 * command palette, search or a push.
 */
export type NavOrigin =
  { kind: 'needs-you' } | { kind: 'ramu'; topicId: string | null } | { kind: 'threads' } | { kind: 'none' }

/**
 * A thread to open. One that is itself a Ramu conversation (the main chat or a topic's chat) carries `conversation`
 * with its topic, null for the main chat, because its home is Ramu's chat rather than the thread list.
 */
export interface NavThread {
  taskId: string
  conversation?: { topicId: string | null }
}

/** What the center's header adds above the thread. */
export type NavHeader =
  /** The thread's own header and nothing to return to. */
  | { kind: 'thread' }
  /** "<topic or Main chat> › <thread>", whose first part returns to that chat. */
  | { kind: 'breadcrumb'; topicId: string | null }
  /** A quiet link to the thread's home, for a thread opened from Needs you. */
  | { kind: 'show-in'; home: 'threads' | 'chat' }

export type NavPlacement =
  /** A Ramu conversation is only ever shown as Ramu's chat, so no thread header stands over another section's list. */
  | { center: 'ramu-chat'; topicId: string | null }
  | { center: 'thread'; section: 'needs-you' | 'ramu' | 'threads'; header: NavHeader }

export function placeThread({ thread, origin }: { thread: NavThread; origin: NavOrigin }): NavPlacement {
  if (origin.kind === 'needs-you')
    return {
      center: 'thread',
      section: 'needs-you',
      header: { kind: 'show-in', home: thread.conversation ? 'chat' : 'threads' },
    }
  if (thread.conversation) return { center: 'ramu-chat', topicId: thread.conversation.topicId }
  if (origin.kind === 'ramu')
    return { center: 'thread', section: 'ramu', header: { kind: 'breadcrumb', topicId: origin.topicId } }
  return { center: 'thread', section: 'threads', header: { kind: 'thread' } }
}

/** The origin a thread opened from a section's own list carries; any other section's list counts as Threads. */
export function originOfSection(section: string, topicId: string | null): NavOrigin {
  if (section === 'needs-you') return { kind: 'needs-you' }
  if (section === 'ramu') return { kind: 'ramu', topicId }
  return { kind: 'threads' }
}

/**
 * The item Next or Previous moves to in a list that changes under the person: from the item on screen, or, once that
 * item left the list (it was dealt with), from the place it had, so Next is the one that moved up into it.
 */
export function adjacentItem(
  ids: readonly string[],
  current: string | null,
  delta: 1 | -1,
  lastIndex: number | null = null,
): string | null {
  if (!ids.length) return null
  const at = current === null ? -1 : ids.indexOf(current)
  if (at >= 0) return ids[Math.min(Math.max(at + delta, 0), ids.length - 1)] ?? null
  if (lastIndex === null) return ids[delta === 1 ? 0 : ids.length - 1] ?? null
  const next = delta === 1 ? lastIndex : lastIndex - 1
  return ids[Math.min(Math.max(next, 0), ids.length - 1)] ?? null
}
