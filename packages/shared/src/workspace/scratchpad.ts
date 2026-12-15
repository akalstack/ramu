import type { RepositoryBinding } from '../types'

/**
 * A thread's scratchpad: its own folder on its host, outside the project and the Explorer's tree, for what its agent
 * makes along the way (helper scripts, logs, downloads, drafts) so the working folder keeps only real deliverables.
 * File views name it with this repository id, or {@link scratchpadRepoId} where several threads share the views; its
 * paths are relative to the scratchpad.
 */
export const SCRATCHPAD_REPO = 'scratchpad'

/**
 * The repository id naming one thread's scratchpad. File tabs belong to a checkout that several threads can share, so a
 * tab names whose scratchpad it shows; the bare {@link SCRATCHPAD_REPO} means the context's own thread.
 */
export const scratchpadRepoId = (taskId: string): string => `${SCRATCHPAD_REPO}:${taskId}`

/** Whether a repository id names a scratchpad. */
export const isScratchpadRepo = (repoId: string): boolean =>
  repoId === SCRATCHPAD_REPO || repoId.startsWith(`${SCRATCHPAD_REPO}:`)

/** The thread whose scratchpad a repository id names in a context, or null when it names no scratchpad. */
export function scratchpadThreadOf(repoId: string, ctx: string): string | null {
  if (repoId === SCRATCHPAD_REPO) return ctx
  return repoId.startsWith(`${SCRATCHPAD_REPO}:`) ? repoId.slice(SCRATCHPAD_REPO.length + 1) || null : null
}

/** How much one thread's scratchpad may hold by default, in MB; Settings → Threads changes it. */
export const DEFAULT_SCRATCHPAD_CAP_MB = 500

/** How many files a listing returns; the count and size still cover every file. */
export const SCRATCHPAD_LIST_LIMIT = 500

export interface ScratchpadFile {
  /** Relative to the scratchpad, with `/` between folders. */
  path: string
  bytes: number
  modifiedAt: number
}

export interface ScratchpadListing {
  /** The folder on the host, for Copy path and the agent; it may not exist yet. */
  path: string
  /** Whether the folder exists yet: it is made the first time an agent works in the thread. */
  exists: boolean
  /** Newest first, at most {@link SCRATCHPAD_LIST_LIMIT}. */
  files: ScratchpadFile[]
  /** Every file, including those past the listing's limit. */
  count: number
  bytes: number
  capBytes: number
  /** At or over its cap: the agent is told to clear room, and the Explorer says so. */
  full: boolean
}

const MB = 1024 * 1024

/** A cap in MB as bytes; 0 or less is no cap. */
export const scratchpadCapBytes = (capMb: number): number => (capMb > 0 ? capMb * MB : Number.POSITIVE_INFINITY)

export const scratchpadFull = (bytes: number, capBytes: number): boolean => bytes >= capBytes

/** What an agent reads once the scratchpad reaches its cap. English, as agent-facing text is. */
export function scratchpadFullMessage(path: string, bytes: number, capBytes: number): string {
  const mb = (value: number) => `${Math.round(value / MB)} MB`
  return `This thread's scratchpad (${path}) is full: it holds ${mb(bytes)} of its ${mb(capBytes)} cap. Delete files there you no longer need, or move what is worth keeping into the working folder, before writing more to it. The person can raise the cap in Settings → Threads.`
}

/**
 * A command as a person reads it: the scratchpad's long host path shortened to `scratchpad`, so a script the agent runs
 * from there shows as `node scratchpad/merge.mjs`.
 */
export function scratchpadCommandName(command: string, scratchpad: string | undefined): string {
  if (!scratchpad) return command
  return command.split(scratchpad).join('scratchpad')
}

/** Whether a command runs from the scratchpad: started in it, or naming a file in it. */
export const usesScratchpad = (command: { cwd: string; command: string }, scratchpad: string): boolean =>
  command.cwd === scratchpad || command.cwd.startsWith(`${scratchpad}/`) || command.command.includes(scratchpad)

/** The scratchpad as the folder a file view reads from; its place on the host is the server's to know. */
export function scratchpadFolderBinding(ctx: string, repoId: string = SCRATCHPAD_REPO): RepositoryBinding {
  return {
    taskId: ctx,
    repoId,
    repoName: 'Scratchpad',
    folderOnly: true,
    mode: 'current',
    cwd: '',
    taskBranch: null,
    baseRef: null,
    setupState: 'ready',
    setupError: null,
  }
}
