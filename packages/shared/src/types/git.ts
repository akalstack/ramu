import type { AgentProvider } from './agent'

export type GitFileState =
  'modified' | 'added' | 'deleted' | 'renamed' | 'copied' | 'type-changed' | 'untracked' | 'unmerged'

export interface GitStatusEntry {
  path: string
  origPath?: string
  /** Change between HEAD and index, or null. */
  staged: GitFileState | null
  /** Change between index and working tree, or null. */
  unstaged: GitFileState | null
  /** For a conflicted file: its conflict markers are all gone, so it only needs staging to count as resolved. */
  resolved?: boolean
}

/** One uncommitted change of a file; a file staged and then edited again has two. */
export interface GitWorkingFile {
  path: string
  staged: boolean
  /** Lines; absent for a binary file, or a new one too large to count. */
  added?: number
  removed?: number
  binary?: true
  /** Differs once either side of the change does. */
  signature: string
}

export interface GitStatus {
  branch: string | null
  detached: boolean
  oid: string | null
  upstream: string | null
  ahead: number
  behind: number
  entries: GitStatusEntry[]
  /** A rebase or merge left in progress, usually by a conflicting pull. */
  operation?: GitOperation | null
  /** Whether any remote is configured; without one there is nothing to sync or publish to. */
  remote?: boolean
}

export type GitOperation = 'rebase' | 'merge'

/**
 * One cached read of a checkout's Git state on the host. `status` and `lineStats` follow the working tree and the index;
 * the others follow HEAD and the refs, which also move the first two.
 */
export type GitStatePart = 'status' | 'lineStats' | 'branches' | 'history' | 'stashes'

/** The `git:state` event: parts of the checkout at `cwd` that may have changed, once per settled change. */
export interface GitStateChange {
  cwd: string
  /** Counts this checkout's announced changes since the host started watching it. */
  revision: number
  parts: GitStatePart[]
}

export type PullMode = 'rebase' | 'merge' | 'ff-only'
/** How drafted commit messages are worded: Conventional Commits, the repository's own recent style, or the user's instructions. */
export type CommitStyle = 'conventional' | 'repository' | 'custom'
export type CommitAction = 'commit' | 'push' | 'sync'

export type DiffSide = 'HEAD' | 'INDEX' | 'WORKTREE'

/** One side of a binary diff: its size in bytes, and the picture as a data URL for an image the caller asked for. */
export interface DiffBinarySide {
  size: number
  url?: string
}

export interface DiffContents {
  original: string
  modified: string
  /** Set for an image or other binary file, whose text sides are empty; a side is null where the file does not exist. */
  binary?: { original: DiffBinarySide | null; modified: DiffBinarySide | null }
}

/** `images` adds each side of a changed picture as a data URL, which only a diff that shows it needs. */
export interface DiffOptions {
  images?: boolean
}

export interface GitCommit {
  oid: string
  shortOid: string
  author: string
  timestamp: number
  subject: string
  refs: string
  /** Not yet on the branch's upstream. */
  outgoing?: boolean
  /** On the branch's upstream, as last fetched, and not here yet. */
  incoming?: boolean
  /** Its page on the hosting service, for a commit that is there. */
  url?: string
}
/** Commits of a branch's history after some already listed. */
export interface GitCommitPage {
  commits: GitCommit[]
  more: boolean
}
export interface GitBranchInfo {
  name: string
  current: boolean
  upstream: string
  /** The folder of the worktree that has the branch checked out, this one included; empty when none has. */
  worktree: string
  /**
   * Checked out in a worktree other than this one, at `worktree`, so Git will not switch to it here. Left out by hosts
   * that predate it; read it through `inOtherWorktree` (`@ramu/shared/branchSections`).
   */
  otherWorktree?: boolean
}
/** `branch` is a suggested feature branch name, present when one was asked for. */
export interface CommitDraft {
  message: string
  fingerprint: string
  provider: AgentProvider
  model: string
  branch?: string
}

export interface GitCommitFile {
  path: string
  origPath?: string
  status: string
}
export interface GitStash {
  oid: string
  ref: string
  subject: string
}

/** Branch choice captured before a commit, checked again under the repository lock. */
/** `autoBranch` names the new branch on the server: from `newBranch` when given (an AI suggestion), else the commit subject. */
export interface CommitBranchOptions {
  expectedBranch: string | null
  newBranch?: string
  autoBranch?: boolean
}

/** A conflicted file, as the conflict view shows it. */
export interface ConflictFile {
  path: string
  /** The file's text with its markers; null when it is binary, too large or deleted here. */
  text: string | null
  /** Of the text on disk, so a choice made on a stale view is refused. */
  hash: string | null
  hunks: import('../conflicts').ConflictHunk[]
  /** Whether each side still has the file; false means that side deleted it. */
  current: boolean
  incoming: boolean
  reason: 'binary' | 'too-large' | 'deleted' | null
}
