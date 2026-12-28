import { NO_PROJECT, type Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { isConversation, isInAppChat } from './conversations'
import { keepsGroups } from './projectGroups'
import { shownDone } from './threadDone'

/**
 * One menu for a chat or a thread: which actions it offers, in which groups and order, with which label, icon and
 * shortcut. The desktop list's row, the desktop thread's title, the phone's long-press sheet and the phone's chat
 * screen menu all draw from it, so an action sits in the same place on every device and an action that does not fit
 * (Mark done on a chat, Pull requests without a repository) shows nowhere.
 *
 * Its order is by use: open and organise, continue, look at, messages and reports, finish, and what destroys last.
 */
export type ThreadAction =
  | 'select'
  | 'rename'
  | 'rename-workspace'
  | 'pin'
  | 'group'
  | 'copy-link'
  | 'copy'
  | 'pull-requests'
  | 'schedule'
  | 'change-model'
  | 'follow'
  | 'clear-chat'
  | 'details'
  | 'instructions'
  | 'context'
  | 'stop'
  | 'stop-started'
  | 'pause'
  | 'resume'
  | 'done'
  | 'archive'
  | 'close'
  | 'report-problem'
  | 'delete'

/**
 * What acts on the conversation itself, which the desktop's menu offers from a list row too: the phone has these on the
 * thread's own screen.
 */
export type ConversationAction =
  'copy-branch' | 'continue' | 'continue-host' | 'merge-back' | 'find' | 'tool-calls' | 'agents' | 'aside'

export type ThreadMenuAction = ThreadAction | ConversationAction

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
  /** Another thread started it and it has a turn to stop. */
  stoppable?: boolean
  /** How many threads it started, and theirs, have a turn to stop. */
  startedRunning?: number
  /** A chat's standing instructions, or a thread a chat started with some; absent from an older host. */
  instructions?: Task['instructions'] | undefined
  /** A chat whose host keeps the repositories and folders it works with. */
  context?: boolean
  /** Whether a chat is paused; absent from a host that cannot pause, which keeps Stop all started threads. */
  paused?: boolean | undefined
  /** A project whose host keeps the person's groups, so it can go into one. */
  groups?: boolean
  /** False when the chat's host cannot serve bulk model changes (offline or outdated), so the action stays hidden. */
  changeModel?: boolean
}

/** What the desktop's menu also reads, to reach into the conversation. */
export interface ConversationFacts {
  /** Whether conversations of this kind show their tool calls on this device. */
  toolCalls: 'shown' | 'hidden'
  /** It has an agent session, so there is something to continue. */
  started: boolean
  /** The names of the other connected hosts it can continue on. */
  hosts: readonly string[]
  /** The title of the thread it was forked from, which Merge back sends its outcome to. */
  mergeTarget?: string | null
  /** The branch its work lands on. */
  branch?: string | null
  /**
   * The open thread names its folder, host and branch under its message box, each with a menu of its own. What those
   * offer (its context, another host, its branch) is left out here wherever that row shows.
   */
  placeRow?: boolean
}

/** The icon each platform draws for an action, by name. */
export type ThreadActionIcon =
  | 'select'
  | 'rename'
  | 'workspace'
  | 'pin'
  | 'unpin'
  | 'group'
  | 'link'
  | 'copy'
  | 'pull-request'
  | 'schedule'
  | 'model'
  | 'follow'
  | 'clear'
  | 'details'
  | 'instructions'
  | 'context'
  | 'stop'
  | 'pause'
  | 'resume'
  | 'done'
  | 'reopen'
  | 'archive'
  | 'unarchive'
  | 'close'
  | 'problem'
  | 'delete'

export type ConversationIcon =
  'branch' | 'continue' | 'host' | 'merge' | 'find' | 'show-tool-calls' | 'hide-tool-calls' | 'agents' | 'aside'

export type ThreadMenuIcon = ThreadActionIcon | ConversationIcon

/** Entries that belong together: a menu with room for submenus folds three or more of one into it. */
export type ThreadMenuFolder = 'copy' | 'continue'

export interface ThreadMenuItem<Action = ThreadMenuAction, Icon = ThreadMenuIcon> {
  action: Action
  /** English source text; each platform translates it. */
  label: string
  values?: { 0: number | string }
  icon: Icon
  /** Its keyboard shortcut in the thread on screen ("mod+f"). */
  keys?: string
  folder?: ThreadMenuFolder
  /** Destroys something the person cannot get back by another tap: drawn in the danger tone, and asks first. */
  danger?: boolean
}

export const threadMenuKind = (task: Pick<Task, 'projectId' | 'channel'>): ThreadMenuKind =>
  isInAppChat(task) ? 'chat' : isConversation(task) ? 'chat-app' : 'thread'

/** The facts the menu reads from a task, the same on every device; `device` adds what only the surface knows. */
export function threadMenuFacts(
  task: Pick<Task, 'projectId' | 'channel' | 'status' | 'doneAt' | 'pinnedAt' | 'pullRequest'> &
    Partial<Pick<Task, 'instructions' | 'contextItems' | 'paused' | 'group'>>,
  device: Pick<
    ThreadMenuFacts,
    'viewOnly' | 'list' | 'workspace' | 'tabOpen' | 'stoppable' | 'startedRunning' | 'changeModel'
  >,
): ThreadMenuFacts {
  const archived = task.status === 'archived'
  const done = shownDone(task)
  return {
    kind: threadMenuKind(task),
    archived,
    done,
    pinned: !!task.pinnedAt,
    ...(task.instructions ? { instructions: task.instructions } : {}),
    ...(task.contextItems !== undefined ? { context: true } : {}),
    ...(task.paused !== undefined ? { paused: task.paused } : {}),
    ...(isInAppChat(task) && keepsGroups(task) ? { groups: true } : {}),
    kept: !!task.channel?.kept && !archived && !done,
    repo: task.projectId !== NO_PROJECT || !!task.pullRequest,
    ...device,
  }
}

function item(action: ThreadAction, facts: ThreadMenuFacts): ThreadMenuItem<ThreadAction, ThreadActionIcon> {
  switch (action) {
    case 'select':
      return { action, label: 'Select', icon: 'select' }
    case 'rename':
      return { action, label: 'Rename…', icon: 'rename' }
    case 'rename-workspace':
      return { action, label: 'Rename workspace…', icon: 'workspace' }
    case 'pin':
      return facts.pinned ? { action, label: 'Unpin', icon: 'unpin' } : { action, label: 'Pin', icon: 'pin' }
    case 'group':
      return { action, label: 'Move to group', icon: 'group' }
    case 'copy-link':
      return { action, label: 'Copy link', icon: 'link', folder: 'copy' }
    case 'copy':
      return { action, label: 'Copy conversation as text', icon: 'copy', folder: 'copy' }
    case 'pull-requests':
      return { action, label: 'Pull requests…', icon: 'pull-request' }
    case 'schedule':
      return { action, label: 'Schedule a message…', icon: 'schedule' }
    case 'change-model':
      return { action, label: 'Change model for this project and its threads…', icon: 'model' }
    case 'follow':
      return { action, label: 'Follow in project…', icon: 'follow' }
    case 'details':
      return { action, label: 'Project details', icon: 'details' }
    case 'instructions':
      return {
        action,
        label: facts.instructions === 'started' ? 'Project instructions' : 'Instructions…',
        icon: 'instructions',
      }
    case 'context':
      return { action, label: 'Context…', icon: 'context' }
    case 'clear-chat':
      return { action, label: 'Clear conversation…', icon: 'clear', danger: true }
    case 'stop':
      return { action, label: 'Stop thread', icon: 'stop' }
    case 'stop-started':
      return { action, label: 'Stop all started threads ({0})', values: { 0: facts.startedRunning! }, icon: 'stop' }
    case 'pause':
      return { action, label: 'Pause project', icon: 'pause' }
    case 'resume':
      return { action, label: 'Resume project', icon: 'resume' }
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

function conversationItem(
  action: ConversationAction,
  facts: ThreadMenuFacts,
  { toolCalls, hosts, mergeTarget }: ConversationFacts,
): ThreadMenuItem<ConversationAction, ConversationIcon> {
  switch (action) {
    case 'copy-branch':
      return { action, label: 'Copy branch name', icon: 'branch', folder: 'copy' }
    case 'continue':
      return {
        action,
        label: facts.kind === 'thread' ? 'Continue in new thread' : 'Continue in new project',
        icon: 'continue',
        folder: 'continue',
      }
    case 'continue-host':
      // One entry however many hosts there are: the dialog it opens picks between them.
      return hosts.length === 1
        ? { action, label: 'Continue on {0}', values: { 0: hosts[0]! }, icon: 'host', folder: 'continue' }
        : { action, label: 'Continue on another host…', icon: 'host', folder: 'continue' }
    case 'merge-back':
      return { action, label: 'Merge back into {0}', values: { 0: mergeTarget! }, icon: 'merge', folder: 'continue' }
    case 'find':
      return { action, label: 'Find in conversation', icon: 'find', keys: 'mod+f' }
    case 'tool-calls':
      return toolCalls === 'shown'
        ? { action, label: 'Hide tool calls', icon: 'hide-tool-calls' }
        : { action, label: 'Show tool calls', icon: 'show-tool-calls' }
    case 'agents':
      return { action, label: 'Agents', icon: 'agents', keys: 'mod+alt+a' }
    case 'aside':
      return { action, label: 'Side questions', icon: 'aside', keys: 'mod+shift+a' }
  }
}

const when = <T>(shown: unknown, ...actions: T[]): T[] => (shown ? actions : [])

function groups(facts: ThreadMenuFacts, conversation?: ConversationFacts): ThreadMenuAction[][] {
  const { viewOnly, archived, kept } = facts
  const thread = facts.kind === 'thread'
  const act = !viewOnly && !archived
  const pausable = facts.kind === 'chat' && facts.paused !== undefined
  // The row belongs to the message box, which a device that only reads and an archived thread do not have.
  const placed = act && !!conversation?.placeRow
  return [
    when(act && facts.list, 'select'),
    [
      ...when(act, 'rename' as const),
      ...when(act && thread && facts.workspace, 'rename-workspace' as const),
      ...when(act, 'pin' as const),
      ...when(act && facts.groups, 'group' as const),
      // Folding is this device's own choice, so a viewer and an archived chat have it too.
      // A link needs nothing from the host, so every menu has it, before the copy of the whole conversation.
      'copy-link',
      // On the phone an archived one is brought back before anything else is done with it.
      ...when(conversation || !archived || viewOnly, 'copy' as const),
      ...when(conversation?.branch && !placed, 'copy-branch' as const),
    ],
    viewOnly
      ? []
      : [
          ...when(conversation?.started, 'continue' as const),
          ...when(conversation?.started && conversation.hosts.length && !placed, 'continue-host' as const),
          ...when(conversation?.mergeTarget, 'merge-back' as const),
        ],
    when(conversation, 'find', 'tool-calls', 'agents', 'aside'),
    [
      // Where a project works and the repositories it used, on a device that only reads too.
      ...when(!thread && (conversation || !archived), 'details' as const),
      ...when(!viewOnly && facts.instructions, 'instructions' as const),
      ...when(!viewOnly && facts.context && !placed, 'context' as const),
    ],
    act
      ? [
          ...when(!thread && facts.changeModel !== false, 'change-model' as const),
          ...when(thread && facts.repo, 'pull-requests' as const),
          'schedule',
          // Reports name the thread and attach its state; a chat is the one reported to.
          ...when(thread, 'follow' as const, 'report-problem' as const),
        ]
      : [],
    [
      // A conversation is kept and talked to, never finished.
      ...when(act && thread, 'done' as const),
      ...when(!viewOnly && !kept, 'archive' as const),
      ...when(facts.tabOpen, 'close' as const),
      ...when(act && facts.stoppable, 'stop' as const),
      // Pausing a chat stops its turn and its threads', so it stands in for stopping them one batch at a time.
      ...when(act && pausable, facts.paused ? ('resume' as const) : ('pause' as const)),
      ...when(act && !pausable && facts.startedRunning, 'stop-started' as const),
    ],
    [...when(act && !thread, 'clear-chat' as const), ...when(!viewOnly && !kept, 'delete' as const)],
  ].filter((group) => group.length) as ThreadMenuAction[][]
}

const CONVERSATION_ACTIONS: ReadonlySet<ThreadMenuAction> = new Set<ConversationAction>([
  'copy-branch',
  'continue',
  'continue-host',
  'merge-back',
  'find',
  'tool-calls',
  'agents',
  'aside',
])
const actsOnConversation = (action: ThreadMenuAction): action is ConversationAction => CONVERSATION_ACTIONS.has(action)

/**
 * The menu's groups, each set apart from the next by a divider, in order. With `conversation`, it also has the actions
 * that reach into the conversation.
 */
export function threadMenu(facts: ThreadMenuFacts): ThreadMenuItem<ThreadAction, ThreadActionIcon>[][]
export function threadMenu(facts: ThreadMenuFacts, conversation: ConversationFacts): ThreadMenuItem[][]
export function threadMenu(facts: ThreadMenuFacts, conversation?: ConversationFacts): ThreadMenuItem[][] {
  return groups(facts, conversation).map((group) =>
    group.map((action) =>
      actsOnConversation(action) ? conversationItem(action, facts, conversation!) : item(action, facts),
    ),
  )
}

/** A folder's own entry, whose submenu holds its items. */
export interface ThreadMenuFold {
  folder: ThreadMenuFolder
  label: string
  icon: ThreadMenuIcon
  items: ThreadMenuItem[]
}

const FOLDERS: Record<ThreadMenuFolder, Pick<ThreadMenuFold, 'label' | 'icon'>> = {
  copy: { label: 'Copy', icon: 'copy' },
  continue: { label: 'Continue', icon: 'continue' },
}

/** Entries that belong together become one submenu once a submenu saves the reader something: three or more of them. */
const FOLDS_FROM = 3

/** One group of the menu with its longer folders as submenus, each where its first entry stood. */
export function foldThreadMenu(group: readonly ThreadMenuItem[]): (ThreadMenuItem | ThreadMenuFold)[] {
  return group.flatMap((entry, index): (ThreadMenuItem | ThreadMenuFold)[] => {
    const { folder } = entry
    const items = folder ? group.filter((other) => other.folder === folder) : []
    if (!folder || items.length < FOLDS_FROM) return [entry]
    return group.findIndex((other) => other.folder === folder) === index ? [{ folder, ...FOLDERS[folder], items }] : []
  })
}

type StopFacts = Pick<Task, 'status' | 'doneAt' | 'hold' | 'waitsOn' | 'executionState'>

/** Whether a thread has a turn to stop: at work, asking, or held before one. */
export const hasTurnToStop = (task: StopFacts) =>
  !task.doneAt &&
  (task.status === 'running' ||
    task.status === 'needs-input' ||
    !!task.hold ||
    // Never started, and starts by itself after another thread.
    (!!task.waitsOn && !task.executionState))

/** How many threads "Stop all started threads" stops: those `parentTaskId` started, and theirs, with a turn to stop. */
export function stoppableStarted(
  parentTaskId: string,
  tasks: readonly (StopFacts & Pick<Task, 'id' | 'startedFrom'>)[],
): number {
  const under = new Set([parentTaskId])
  let count = 0
  for (const parent of under)
    for (const task of tasks)
      if (parentThreadId(task) === parent && !under.has(task.id)) {
        under.add(task.id)
        if (task.status !== 'archived' && hasTurnToStop(task)) count++
      }
  return count
}

/** What the thread menu offers to stop: the thread itself when another started it, and the threads under it. */
export function threadStopFacts(
  task: StopFacts & Pick<Task, 'id' | 'startedFrom'>,
  tasks: readonly (StopFacts & Pick<Task, 'id' | 'startedFrom'>)[],
) {
  return {
    stoppable: !!parentThreadId(task) && hasTurnToStop(task),
    startedRunning: stoppableStarted(task.id, tasks),
  }
}
