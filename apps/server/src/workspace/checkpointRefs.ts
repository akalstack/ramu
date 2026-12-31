// A thread's checkpoints on its project's remote: a private ref per thread, never a branch, so pushing one starts no CI
// and offers no pull request. Every call goes through the Git service with argument arrays.
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { GitError, git } from './git'

/** Checkpoint and marker commits are Ramu's own, so they never borrow the person's Git author. */
export const RAMU_AUTHOR = {
  GIT_AUTHOR_NAME: 'Ramu',
  GIT_AUTHOR_EMAIL: 'checkpoint@ramu.invalid',
  GIT_COMMITTER_NAME: 'Ramu',
  GIT_COMMITTER_EMAIL: 'checkpoint@ramu.invalid',
}

const CHECKPOINT = 'Ramu-Checkpoint'
const MOVED_HOST_ID = 'Ramu-Continued-On'
const MOVED_HOST = 'Ramu-Continued-Host'
const MOVED_THREAD = 'Ramu-Continued-Thread'

export const checkpointRef = (taskId: string) => `refs/ramu/${taskId}`

/** Where a thread now lives, read from the marker the host that continued it left on its ref. */
export interface MovedTo {
  hostId: string
  host: string
  taskId: string
}

const trailer = (message: string, key: string) => new RegExp(`^${key}: (.+)$`, 'm').exec(message)?.[1]?.trim() ?? null

export function movedTo(message: string): MovedTo | null {
  const hostId = trailer(message, MOVED_HOST_ID)
  if (!hostId) return null
  return { hostId, host: trailer(message, MOVED_HOST) ?? hostId, taskId: trailer(message, MOVED_THREAD) ?? '' }
}

/**
 * The checkout's files as a tree, uncommitted and new files included, built in a copy of the index so the person's
 * staging area is untouched.
 */
export async function snapshotTree(cwd: string): Promise<{ head: string; tree: string; changed: boolean }> {
  const head = (await git(cwd, ['rev-parse', 'HEAD'])).trim()
  const folder = await mkdtemp(join(tmpdir(), 'ramu-checkpoint-'))
  try {
    const index = join(folder, 'index')
    const real = (await git(cwd, ['rev-parse', '--git-path', 'index'])).trim()
    // Starting from the real index lets Git skip files whose timestamps say they are unchanged.
    const copied = await copyFile(isAbsolute(real) ? real : join(cwd, real), index).then(
      () => true,
      () => false,
    )
    const env = { GIT_INDEX_FILE: index }
    if (!copied) await git(cwd, ['read-tree', 'HEAD'], { env })
    await git(cwd, ['add', '-A'], { env })
    const tree = (await git(cwd, ['write-tree'], { env })).trim()
    return { head, tree, changed: tree !== (await git(cwd, ['rev-parse', 'HEAD^{tree}'])).trim() }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** The commit a checkpoint pushes: HEAD itself, or one on top of it carrying the uncommitted changes. */
export async function checkpointCommit(
  cwd: string,
  snapshot: { head: string; tree: string; changed: boolean },
  taskId: string,
): Promise<string> {
  if (!snapshot.changed) return snapshot.head
  const message = `Ramu checkpoint\n\n${CHECKPOINT}: ${taskId}\n`
  return (
    await git(cwd, ['commit-tree', snapshot.tree, '-p', snapshot.head], { input: message, env: RAMU_AUTHOR })
  ).trim()
}

/** Whether HEAD has commits that no remote branch has yet. */
export async function unpublished(cwd: string): Promise<boolean> {
  return !!(await git(cwd, ['rev-list', '-n', '1', 'HEAD', '--not', '--remotes']).catch(() => '')).trim()
}

/**
 * Pushes a commit to a private ref only while the ref is still where this host left it (absent before the first
 * push), skipping hooks. `moved` means another host changed it: the thread continued there.
 */
export async function pushCheckpoint(
  cwd: string,
  remote: string,
  commit: string,
  ref: string,
  expected: string | null,
): Promise<'pushed' | 'moved'> {
  try {
    await git(cwd, ['push', '--no-verify', `--force-with-lease=${ref}:${expected ?? ''}`, remote, `${commit}:${ref}`])
    return 'pushed'
  } catch (error) {
    if (error instanceof GitError && /stale info|\(fetch first\)|\[rejected\]/.test(error.stderr)) return 'moved'
    throw error
  }
}

/** Where a private ref points on the remote now, or null when it is not there. */
export async function remoteRef(cwd: string, remote: string, ref: string): Promise<string | null> {
  const line = (await git(cwd, ['ls-remote', remote, ref])).split('\n').find((entry) => entry.endsWith(`\t${ref}`))
  return line?.split('\t')[0] ?? null
}

/** Fetches a private ref to a local one and reads its commit and message. */
export async function fetchCheckpoint(
  cwd: string,
  remote: string,
  ref: string,
  local: string,
): Promise<{ commit: string; message: string }> {
  await git(cwd, ['fetch', '--no-tags', '--no-write-fetch-head', remote, `+${ref}:${local}`])
  const commit = (await git(cwd, ['rev-parse', '--verify', local])).trim()
  return { commit, message: await git(cwd, ['log', '-1', '--format=%B', commit]) }
}

/** The checkpoint a marker sits on; a checkpoint is its own. */
export async function checkpointUnder(cwd: string, commit: string, message: string): Promise<string> {
  return movedTo(message) ? (await git(cwd, ['rev-parse', `${commit}^`])).trim() : commit
}

/**
 * Claims a thread's ref for the host continuing it: a marker commit on top of the checkpoint names where the thread
 * lives now, so the old host stops instead of pushing over it. `expected` is where the ref is now: the checkpoint, or
 * this host's earlier marker when it names the new thread.
 */
export async function markMoved(
  cwd: string,
  remote: string,
  ref: string,
  checkpoint: string,
  to: MovedTo,
  expected = checkpoint,
): Promise<{ outcome: 'pushed' | 'moved'; marker: string }> {
  const message = `Ramu: continued on ${to.host}\n\n${MOVED_HOST_ID}: ${to.hostId}\n${MOVED_HOST}: ${to.host}\n${MOVED_THREAD}: ${to.taskId}\n`
  const marker = (
    await git(cwd, ['commit-tree', `${checkpoint}^{tree}`, '-p', checkpoint], { input: message, env: RAMU_AUTHOR })
  ).trim()
  return { outcome: await pushCheckpoint(cwd, remote, marker, ref, expected), marker }
}

/** A worktree started at a checkpoint gets its uncommitted changes back as uncommitted changes. */
export async function unpackCheckpoint(cwd: string): Promise<void> {
  const message = await git(cwd, ['log', '-1', '--format=%B', 'HEAD'])
  if (trailer(message, CHECKPOINT)) await git(cwd, ['reset', '-q', 'HEAD~1'])
}
