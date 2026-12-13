import { NO_PROJECT, type Task } from '../types/workspace'
import { isConversation, isInAppChat } from './conversations'
import { shownDone } from './threadDone'

/**
 * One menu for a chat or a thread: which actions it offers, in which groups and order, with which label and icon. The
 * desktop list's row, the desktop thread's header, the phone's long-press sheet and the phone's chat screen menu all
 * draw from it, so an action sits in the same place on every device and an action that does not fit (Mark done on a
 * chat, Pull requests without a repository) shows nowhere.
 */
export type ThreadMenuAction =
  | 'select'
  | 'rename'
  | 'rename-workspace'
  | 'pin'
  | 'copy'
  | 'pull-requests'
  | 'schedule'
  | 'follow'
  | 'clear-chat'
  | 'done'
  | 'archive'
  | 'close'
  | 'report-problem'
  | 'delete'

/** A chat with Ramu in the app, a chat app's conversation (Telegram and the like), or a thread of work. */
export type ThreadMenuKind = 'chat' | 'chat-app' | 'thread'

export interface ThreadMenuFacts {
  kind: ThreadMenuKind
  archived: boolean
  /** Done, and not still delivering on its way there. */
  done: boolean
  pinned: boolean
  /** A chat app's conversation kept while the app is linked: it is cleared, never archived or deleted. */
  kept: boolean
  /** It works in a repository, or has a pull request, so its pull requests can be managed. */
  repo: boolean
  /** This device may only read the host: copying (and closing its tab) is all it can do. */
  viewOnly: boolean
  /** Opened from a list, where several rows can be selected; a thread's own screen has no Select. */
  list?: boolean
  /** Its worktree has a name the person can change (desktop). */
  workspace?: boolean
  /** It is open in a tab that can be closed without stopping it (desktop). */
  tabOpen?: boolean
}

/** The icon each platform draws for an action, by name. */
export type ThreadMenuIcon =
  | 'select'
  | 'rename'
  | 'workspace'
  | 'pin'
  | 'unpin'
  | 'link'
  | 'pull-request'
  | 'schedule'
  | 'follow'
  | 'clear'
  | 'done'
  | 'reopen'
  | 'archive'
  | 'unarchive'
  | 'close'
  | 'problem'
  | 'delete'

export interface ThreadMenuItem {
  action: ThreadMenuAction
  /** English source text; each platform translates it. */
  label: string
  icon: ThreadMenuIcon
  /** Destroys something the person cannot get back by another tap: drawn in the danger tone, and asks first. */
  danger?: boolean
}

export const threadMenuKind = (task: Pick<Task, 'projectId' | 'channel'>): ThreadMenuKind =>
  isInAppChat(task) ? 'chat' : isConversation(task) ? 'chat-app' : 'thread'

/** The facts the menu reads from a task, the same on every device; `device` adds what only the surface knows. */
export function threadMenuFacts(
  task: Pick<Task, 'projectId' | 'channel' | 'status' | 'doneAt' | 'delivery' | 'pinnedAt' | 'pullRequest'>,
  device: Pick<ThreadMenuFacts, 'viewOnly' | 'list' | 'workspace' | 'tabOpen'>,
): ThreadMenuFacts {
  const archived = task.status === 'archived'
  const done = shownDone(task)
  return {
    kind: threadMenuKind(task),
    archived,
    done,
    pinned: !!task.pinnedAt,
    kept: !!task.channel?.kept && !archived && !done,
    repo: task.projectId !== NO_PROJECT || !!task.pullRequest,
    ...device,
  }
}

function item(action: ThreadMenuAction, facts: ThreadMenuFacts): ThreadMenuItem {
  switch (action) {
    case 'select':
      return { action, label: 'Select', icon: 'select' }
    case 'rename':
      return { action, label: 'Rename…', icon: 'rename' }
    case 'rename-workspace':
      return { action, label: 'Rename workspace…', icon: 'workspace' }
    case 'pin':
      return facts.pinned ? { action, label: 'Unpin', icon: 'unpin' } : { action, label: 'Pin', icon: 'pin' }
    case 'copy':
      return { action, label: 'Copy link', icon: 'link' }
    case 'pull-requests':
      return { action, label: 'Pull requests…', icon: 'pull-request' }
    case 'schedule':
      return { action, label: 'Schedule a message…', icon: 'schedule' }
    case 'follow':
      return { action, label: 'Follow in chat…', icon: 'follow' }
    case 'clear-chat':
      return { action, label: 'Clear chat…', icon: 'clear', danger: true }
    case 'done':
      return facts.done ? { action, label: 'Reopen', icon: 'reopen' } : { action, label: 'Mark done', icon: 'done' }
    case 'archive':
      return facts.archived
        ? { action, label: 'Unarchive', icon: 'unarchive' }
        : { action, label: 'Archive', icon: 'archive' }
    case 'close':
      // A chat has no workspace: closing it only puts its tab away.
      return { action, label: facts.kind === 'thread' ? 'Close workspace' : 'Close tab', icon: 'close' }
    case 'report-problem':
      return { action, label: 'Report a problem…', icon: 'problem' }
    case 'delete':
      return { action, label: 'Delete…', icon: 'delete', danger: true }
  }
}

function groups(facts: ThreadMenuFacts): ThreadMenuAction[][] {
  const close: ThreadMenuAction[] = facts.tabOpen ? ['close'] : []
  if (facts.viewOnly) return [['copy', ...close]]
  // Archived, it is out of the way: bring it back or remove it for good.
  if (facts.archived) return [['archive', ...close], ['delete']]
  const select: ThreadMenuAction[][] = facts.list ? [['select']] : []
  if (facts.kind !== 'thread') {
    // A conversation is kept and talked to, never finished: no Mark done, pull requests or reports to another chat.
    const leave: ThreadMenuAction[] = facts.kept ? [] : ['archive']
    return [
      ...select,
      ['rename', 'pin', 'schedule', 'copy'],
      ['clear-chat', ...leave, ...close],
      ...(facts.kept ? [] : [['delete' as const]]),
    ]
  }
  return [
    ...select,
    [
      'rename',
      ...(facts.workspace ? ['rename-workspace' as const] : []),
      'pin',
      'copy',
      ...(facts.repo ? ['pull-requests' as const] : []),
      'schedule',
      'follow',
    ],
    // Reports name the thread and attach its state; the problem log is the host owner's.
    ['done', 'archive', ...close, 'report-problem'],
    ['delete'],
  ]
}

/** The menu's groups, each set apart from the next by a divider, in order. */
export function threadMenu(facts: ThreadMenuFacts): ThreadMenuItem[][] {
  return groups(facts).map((group) => group.map((action) => item(action, facts)))
}
