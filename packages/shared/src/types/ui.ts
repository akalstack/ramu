// ---- UI persistence ----

export type ViewDescriptor =
  | {
      kind: 'agent'
      id: string
      sessionId: string
      repoId?: string
      sourceSeq?: number
      sourceRequestId?: string
      focusRequestId?: string
      /** Shows the error the thread stopped on, once. */
      focusFailure?: boolean
    }
  | {
      kind: 'file'
      id: string
      repoId: string
      path: string
      preview?: boolean
      /**
       * A file of another thread's checkout, one a chat started, opened beside the chat without leaving it. `repoId` is
       * that thread's; absent for the thread's own files.
       */
      taskId?: string
      /** Shown to read only, so the other thread's work is never edited from here. */
      readOnly?: true
      selection?: { line: number; column: number; endColumn: number; requestId: string }
    }
  | {
      kind: 'diff'
      id: string
      repoId: string
      path: string
      staged: boolean | 'all'
      stash?: boolean
      oid?: string
      preview?: boolean
      /** The project or thread whose checkout it is, when shown beside another thread, as a file's `taskId`. */
      taskId?: string
    }
  /** A commit in full (`oid`), or the branch compared with its upstream; `url` is the commit's page on its service. */
  | {
      kind: 'git'
      id: string
      repoId: string
      title: string
      oid?: string
      url?: string
      preview?: boolean
      taskId?: string
    }
  /** A conflicted file, one conflict at a time, with a side to keep for each. */
  | { kind: 'conflict'; id: string; repoId: string; path: string; taskId?: string }
  /** One routine, as on the Routines page: only pinned to a panel; a conversation's own open in its Routines tab. */
  | { kind: 'routine'; id: string; routineId: string; title: string }
  /** A pull request of the repository: its state, checks, review threads, drafted replies and actions. */
  | {
      kind: 'pull-request'
      id: string
      repoId: string
      url: string
      number: number
      title: string
      /** The thread whose repository it is, when that is another thread than the one showing it, such as one a chat started. */
      taskId?: string
    }
  | {
      kind: 'review'
      id: string
      repoId?: string
      reviewId: string
      taskId: string
      fileId?: string
      threadId?: string
      requestId?: string
    }
  /** Another thread's uncommitted changes, opened beside the thread the person stays in, such as a chat. */
  | { kind: 'checkout'; id: string; taskId: string }
  /**
   * The threads a chat started, in groups, or the one opened from them. Every chat has it first among its tabs, so it is
   * never saved: a saved layout names it only as its active tab.
   */
  | { kind: 'threads'; id: string }
  /**
   * What the panel can open, shown while it has no tab. Like `threads` it is never saved among the tabs, only named as
   * the active one.
   */
  | { kind: 'start'; id: string }
  /**
   * What came of the thread, or of a chat and the threads it started: its pull requests, its artifacts, its
   * routines. One of each per workspace, showing the thread whose conversation is open.
   */
  | { kind: 'pulls'; id: string }
  | { kind: 'outputs'; id: string }
  | { kind: 'routines'; id: string }
  /** A kept artifact opened beside the thread, with the toolbar its kind has. */
  | { kind: 'artifact'; id: string; artifactId: string; title: string }
  /** An integrated-browser tab of this computer's desktop app. The page itself lives in the shell; `url` is where a restored tab reopens. */
  | { kind: 'browser'; id: string; url?: string; tabId?: string; profileId?: string }
  /**
   * The thread's computer or test device, live, with its controls. One of each per workspace, like the browser: each
   * thread sees its own screen in it, and a tab whose screen has ended says so until the thread has one again.
   */
  | { kind: 'screen'; id: string; screen: 'computer' | 'device' }
  /** The workspace's file tree, with search in files as a mode. One per workspace; opening it again shows this one. */
  | { kind: 'explorer'; id: string }
  /** The workspace's changed files with commit, stage and branches, as sections of one tab. One per workspace. */
  | { kind: 'scm'; id: string }
  /**
   * What the thread drew on: its connectors' and skills' calls, grouped by connector. One per workspace; it shows the
   * thread whose chat is open. A build that does not know this kind leaves it out of its tab strip's content.
   */
  | { kind: 'sources'; id: string }
  /** The repositories a project's threads have used, each opening on its own page. One per workspace. */
  | { kind: 'repositories'; id: string }
  /**
   * The threads an ordinary thread started, listed as a project's Threads tab lists its own. A project always has that
   * tab (`threads`); a thread's is opened from its summary, and closes like any other.
   */
  | { kind: 'started'; id: string }
  /**
   * The side chat of one conversation (its Aside), beside it. One per conversation, so opening it again shows the open
   * tab; `taskId` is the thread it belongs to, which names the tab when several are open. A build that does not know this
   * kind leaves it out of its tab strip.
   */
  | { kind: 'aside'; id: string; sessionId: string; taskId?: string }
  /**
   * The sub-agents of one conversation, in the workspace panel beside it. One shared Agents tab per conversation by
   * default (switching agents replaces what it shows, with Back to the list); `dedicated` gives one agent its own tab.
   * `agentId` is the agent shown (absent or `'*'` shows the list). `returnViewId` is the tab active before it opened.
   */
  | {
      kind: 'agents'
      id: string
      sessionId: string
      taskId?: string
      agentId?: string
      dedicated?: boolean
      returnViewId?: string | null
    }
  /**
   * A background command's output (its input, state, output, Stop and Open in terminal), beside the conversation.
   * `returnViewId` is the tab active before it opened.
   */
  | {
      kind: 'command'
      id: string
      sessionId: string
      taskId?: string
      commandId: string
      commandKind: 'terminal' | 'provider'
      name?: string
      returnViewId?: string | null
    }
  /** Without a repoId the terminal starts where the task's agent runs (the workspace). */
  /** A project action's terminal carries its name and command; the command runs once, right after `runAt`, and not again when the view is restored. */
  | {
      kind: 'terminal'
      id: string
      repoId?: string
      title?: string
      command?: string
      runAt?: number
      backgroundId?: string
      /** The thread that owns `backgroundId`: the panel shows the workspace's terminals, but a command is its thread's. */
      backgroundTaskId?: string
      /** The context (project or thread worktree) this terminal started in, when opened from a chat's picker. */
      taskId?: string
    }

export interface TaskUiState {
  terminalGroups?: TerminalGroup[]
  views: ViewDescriptor[]
  /** The tabs the person pinned, in their order: they come before the others and stay until unpinned. */
  pinnedViewIds?: string[]
  /** Active workspace tab (file, review, terminal…) or conversation. */
  activeViewId: string | null
  /** Last focused conversation, kept visible beside the workspace. */
  activeAgentViewId?: string | null
  /** Last editor tab shown before the workspace was hidden, so reopening returns to it. */
  lastWorkspaceViewId?: string | null
  /** Saved by earlier versions, when terminals had their own panel; read and ignored. */
  restoreTerminal?: boolean
  /** Dock width in px when files are open beside the conversation. */
  dockWidth?: number
  activeTerminalId?: string | null
  /** Workspace selection to restore when a terminal leaves the shared tab area. */
  terminalReturnViewId?: string | null
  /** Saved by earlier versions, when terminals had their own panel; read and ignored. */
  terminalOpen?: boolean
  /** Saved by earlier versions; read and ignored. */
  terminalTabPosition?: 'top' | 'right'
  /** Saved by earlier versions; read and ignored. */
  terminalHeight?: number
  /** Saved by earlier versions; read and ignored. */
  terminalDock?: 'right' | 'bottom'
}

export interface TerminalGroup {
  id: string
  terminalIds: string[]
  layout: 'horizontal' | 'vertical'
}

/** Work's tabs: threads (`work`), routines, issues, pull requests and artifacts. Issues shows once a tracker is connected. */
export const WORK_TABS = ['work', 'routines', 'issues', 'pulls', 'artifacts'] as const
export type WorkTab = (typeof WORK_TABS)[number]
export const isWorkTab = (page: string): page is WorkTab => (WORK_TABS as readonly string[]).includes(page)
/** Work's tabs as drawn: Issues only once a tracker is connected, or while it is the tab on screen. */
export const workTabsShown = (issuesAvailable: boolean, current: WorkTab): WorkTab[] =>
  WORK_TABS.filter((tab) => tab !== 'issues' || issuesAvailable || current === 'issues')

/**
 * The sections that show something other than the Threads section's thread: the threads overview (`work`),
 * routines, issues, pull requests, artifacts, Needs you and Usage. The phone's Work tabs are the first few of them.
 */
export const GLOBAL_PAGES = [...WORK_TABS, 'needs-you', 'customize', 'usage'] as const
export type GlobalPage = (typeof GLOBAL_PAGES)[number]

export function isGlobalPage(sidebar: string): sidebar is GlobalPage {
  return (GLOBAL_PAGES as readonly string[]).includes(sidebar)
}

export interface WorkspaceUiState {
  openTaskIds: string[]
  activeTaskId: string | null
  sidebar: 'projects' | 'explorer' | 'search' | 'scm' | GlobalPage
  /** Sidebar sections and projects the user folded (`section:pinned`, `project:<id>`); everything else is open. */
  collapsed?: string[]
  /** What the right-side toggle hid (tool panel and/or workspace), restored when it is toggled back. */
  hiddenRight?: { tool: 'explorer' | 'search' | 'scm' | null; workspace: boolean }
}
