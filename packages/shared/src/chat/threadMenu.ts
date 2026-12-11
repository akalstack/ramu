/**
 * One thread menu: the actions a thread offers and their order, the same in the desktop list's row, the desktop
 * thread's header and the phone's thread sheet, so the person finds an action where they found it on the other device.
 * Each surface draws its own entries; this decides which show.
 */
export type ThreadMenuAction =
  | 'copy'
  | 'rename'
  | 'rename-workspace'
  | 'rename-ai'
  | 'pin'
  | 'pull-requests'
  | 'schedule'
  | 'follow'
  | 'clear-chat'
  | 'done'
  | 'archive'
  | 'close'
  | 'report-problem'
  | 'delete'

export interface ThreadMenuFacts {
  archived: boolean
  /** Done, or delivering on its way to done. */
  done: boolean
  /** A chat app's direct-message thread kept while the app is linked: it is cleared, never archived or deleted. */
  kept: boolean
  /** A conversation, in the app or a chat app, which can be cleared. */
  conversation: boolean
  /** This device may only read the host: copying is all it can do. */
  viewOnly: boolean
  /** Its worktree has a name the person can change (desktop). */
  workspace?: boolean
  /** It is open in a tab that can be closed without stopping it (desktop). */
  tabOpen?: boolean
}

export function threadMenuActions(facts: ThreadMenuFacts): ThreadMenuAction[] {
  const close: ThreadMenuAction[] = facts.tabOpen ? ['close'] : []
  if (facts.viewOnly) return ['copy', ...close]
  return [
    'copy',
    'rename',
    ...(facts.workspace ? ['rename-workspace' as const] : []),
    'rename-ai',
    'pin',
    'pull-requests',
    'schedule',
    'follow',
    ...(facts.conversation ? ['clear-chat' as const] : []),
    ...(!facts.archived && !facts.kept ? ['done' as const] : []),
    // Archive, or Unarchive once it is archived.
    ...(!facts.kept ? ['archive' as const] : []),
    ...close,
    // Reports name the thread and attach its state; the problem log is the host owner's.
    'report-problem',
    ...(!facts.kept ? ['delete' as const] : []),
  ]
}
