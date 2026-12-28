/** What a project's or thread's own screen adds to its ⋯ menu, above the actions every list has too. */
export type ScreenMenuAction =
  | 'find'
  | 'threads'
  | 'files'
  | 'terminal'
  | 'usage'
  | 'tool-calls'
  | 'continue'
  | 'continue-worktree'
  | 'continue-host'
  | 'merge-back'
  | 'browser'
  | 'computer'
  | 'device'
  | 'mcp'
  | 'aside'

/** `continue` and `tools` each open from one row, so new hosts and tools never lengthen the menu. */
export type ScreenMenuGroup = 'here' | 'continue' | 'tools'

export interface ScreenMenuFacts {
  /** This device may only read: its host refuses it files, commands, screens and new threads. */
  viewOnly: boolean
  /** A project, not a thread. */
  project: boolean
  /** The header has the folder button. */
  filesButton: boolean
  /** The header has the Threads button. */
  threadsButton: boolean
  /** The agent has a conversation on its host. */
  started: boolean
  /** The thread is on its host, not only on this phone. */
  onHost: boolean
  /** A fork of a thread this phone can name. */
  fork: boolean
  /** It works in the repository's own checkout. */
  ownCheckout: boolean
  /** Another host is online to continue on. */
  otherHosts: boolean
}

const when = <T>(shown: boolean, ...actions: T[]): T[] => (shown ? actions : [])

/**
 * The rows, in order, for the native menu and the sheet alike. One that cannot be used is left out, and so is one the
 * header has a button for. What the agent runs in the background has its own chip above the message box.
 */
export function screenMenu(facts: ScreenMenuFacts): { group: ScreenMenuGroup; actions: ScreenMenuAction[] }[] {
  const act = !facts.viewOnly
  const groups: { group: ScreenMenuGroup; actions: ScreenMenuAction[] }[] = [
    {
      group: 'here',
      actions: [
        'find',
        ...when(facts.project && !facts.threadsButton, 'threads' as const),
        ...when(act && !facts.filesButton, 'files' as const),
        ...when(act, 'terminal' as const),
        'usage',
        'tool-calls',
      ],
    },
    {
      group: 'continue',
      actions: [
        ...when(act && facts.started && facts.onHost, 'continue' as const),
        ...when(act && facts.started && facts.ownCheckout, 'continue-worktree' as const),
        ...when(act && facts.otherHosts, 'continue-host' as const),
        ...when(act && facts.started && facts.fork, 'merge-back' as const),
      ],
    },
    {
      group: 'tools',
      actions: [
        ...when(act && facts.onHost, 'browser' as const, 'computer' as const),
        ...when(act && facts.started, 'device' as const),
        ...when(facts.started, 'mcp' as const, 'aside' as const),
      ],
    },
  ]
  return groups.filter(({ actions }) => actions.length)
}
