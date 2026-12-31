import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { RAMU_AUTHOR } from './checkpointRefs'
import * as gitCli from './git'
import { driveAway } from './ramuFolder'
import { adminDir } from './worktreeRemoval'
import { writeOwner } from './ownership'

/** One of a thread's worktrees as Ramu recorded it. */
export interface RecordedWorktree {
  repoName: string
  /** The repository's own folder. */
  root: string
  cwd: string
  branch: string
}

export interface RestoredWorktree {
  repoName: string
  branch: string
  /** Refs Ramu holds copies of the folder's unsaved work under, newest last. */
  kept: string[]
}

/** Why a thread's worktree cannot be made again, said in full: nothing was changed. */
export class WorktreeNotRestored extends Error {
  constructor(folder: string, reason: string) {
    super(
      `The folder this thread works in is gone: ${folder}. It could not be brought back because ${reason}. Put that right and send your message again, or continue in a new thread.`,
    )
  }
}

/** The folder's drive is unplugged, so it is not gone and nothing is made in its place. */
export class DriveNotConnected extends Error {
  constructor(folder: string) {
    super(`The drive with this folder is not connected: ${folder}. Connect it and send your message again.`)
  }
}

interface GitWorktree {
  path: string
  head: string | null
  /** Null while it is on no branch. */
  branch: string | null
}

async function gitWorktrees(root: string): Promise<GitWorktree[]> {
  const listed = await gitCli.git(root, ['worktree', 'list', '--porcelain', '-z'])
  return listed.split('\0\0').flatMap((entry) => {
    const lines = entry.split('\0').filter(Boolean)
    const value = (name: string) => lines.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1) ?? null
    const path = value('worktree')
    return path ? [{ path, head: value('HEAD'), branch: value('branch')?.replace(/^refs\/heads\//, '') ?? null }] : []
  })
}

/** The folder Git still keeps for a worktree whose own folder is gone. */
async function staleAdmin(root: string, cwd: string): Promise<string | null> {
  const parent = join(await gitCli.commonGitDir(root), 'worktrees')
  for (const name of await readdir(parent).catch(() => [])) {
    const admin = join(parent, name)
    const link = (await readFile(join(admin, 'gitdir'), 'utf8').catch(() => '')).trim()
    if (link && dirname(resolve(admin, link)) === cwd) return admin
  }
  return null
}

/**
 * Keeps what only Git's record of the missing worktree still holds, before that record goes: files that were staged, and
 * commits no branch has.
 */
async function keepRecorded(tree: RecordedWorktree, stale: GitWorktree): Promise<string | null> {
  if (!stale.head) return null
  const admin = await staleAdmin(tree.root, tree.cwd)
  const index = admin && join(admin, 'index')
  // An index with a merge's conflicts in it makes no tree; the commits are still kept.
  const staged =
    index && existsSync(index)
      ? (await gitCli.git(tree.root, ['write-tree'], { env: { GIT_INDEX_FILE: index } }).catch(() => '')).trim()
      : ''
  const committed = (await gitCli.git(tree.root, ['rev-parse', `${stale.head}^{tree}`])).trim()
  const loose =
    !stale.branch &&
    !!(await gitCli.git(tree.root, ['rev-list', '-n', '1', stale.head, '--not', '--branches', '--remotes'])).trim()
  if ((!staged || staged === committed) && !loose) return null
  const commit =
    staged && staged !== committed
      ? (
          await gitCli.git(tree.root, ['commit-tree', staged, '-p', stale.head], {
            input: 'What a missing worktree had staged\n',
            env: RAMU_AUTHOR,
          })
        ).trim()
      : stale.head
  const ref = `refs/ramu/kept/${keptName(basename(tree.cwd))}-${Date.now()}`
  await gitCli.git(tree.root, ['update-ref', ref, commit])
  return ref
}

const keptName = (name: string) => name.replace(/[^\w.-]/g, '-')

/** Copies Ramu made when it removed a worktree, by the thread or folder they are named after (see `keepInGit`). */
async function keptCopies(root: string, names: readonly string[]): Promise<string[]> {
  const wanted = new Set(names.map(keptName))
  const refs = await gitCli.git(root, ['for-each-ref', '--format=%(refname)', 'refs/ramu/kept/']).catch(() => '')
  return refs.split('\n').filter((ref) => wanted.has(/^refs\/ramu\/kept\/(.+)-\d+$/.exec(ref)?.[1] ?? ''))
}

const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** Makes the folders above a worktree, never outside the folders Ramu manages, links on the way included. */
async function makeParents(cwd: string, roots: readonly string[]): Promise<void> {
  const managed = roots.find((root) => inside(root, cwd))
  if (!managed) throw new Error('it is not in one of the folders Ramu keeps worktrees in')
  await mkdir(dirname(cwd), { recursive: true })
  const parent = await realpath(dirname(cwd))
  if (!inside(await realpath(managed), join(parent, basename(cwd))))
    throw new Error('its folder leads outside the ones Ramu keeps worktrees in')
}

const inWords = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error)
  if (/No space left on device|ENOSPC|disk quota exceeded/i.test(text)) return 'its disk has no space left'
  return text
    .trim()
    .split('\n')
    .at(-1)!
    .replace(/^(fatal|error): /, '')
    .replace(/\.$/, '')
}

interface Planned {
  tree: RecordedWorktree
  branch: string
  stale: GitWorktree | null
  /** The branch is only on the remote; it starts here. */
  from: { ref: string; oid: string } | null
}

/** What making one worktree again takes, or why it cannot be. Changes nothing but the remote's branch it fetches. */
async function plan(tree: RecordedWorktree): Promise<Planned> {
  const refuse = (reason: string) => new WorktreeNotRestored(tree.cwd, reason)
  if (driveAway(tree.cwd)) throw new DriveNotConnected(tree.cwd)
  if (!existsSync(tree.root)) {
    if (driveAway(tree.root)) throw new DriveNotConnected(tree.root)
    throw refuse(`${tree.repoName} is not at ${tree.root} any more`)
  }
  const worktrees = await gitWorktrees(tree.root)
  const stale = worktrees.find((other) => resolve(other.path) === tree.cwd) ?? null
  // The branch it was last on, which its agent may have changed since Ramu made it.
  const branch = stale?.branch ?? tree.branch
  const other = worktrees.find((entry) => entry !== stale && entry.branch === branch)
  if (other) throw refuse(`the branch ${branch} of ${tree.repoName} is checked out in ${other.path}`)
  if (await gitCli.branchExists(tree.root, branch)) return { tree, branch, stale, from: null }
  const { remote } = await gitCli.publishRemote(tree.root, branch)
  const from =
    (await gitCli.fetchedBranch(tree.root, branch).catch(() => null)) ??
    // Offline, what was last fetched of it is still the branch.
    (remote ? await gitCli.localBranch(tree.root, `refs/remotes/${remote}/${branch}`) : null)
  if (!from) throw refuse(`the branch ${branch} is no longer in ${tree.repoName}`)
  return { tree, branch, stale, from }
}

/**
 * Makes a thread's missing worktrees again, each at its own path on its own branch: all of them or none. A folder that
 * is there is never touched, and nothing is reset or discarded. Throws {@link WorktreeNotRestored} or
 * {@link DriveNotConnected} with the reason in words.
 */
export async function restoreWorktrees(
  worktrees: readonly RecordedWorktree[],
  options: {
    /** What copies of these folders' unsaved work may be named after, besides the folders themselves. */
    names: readonly string[]
    roots: readonly string[]
    owner: string
  },
): Promise<RestoredWorktree[]> {
  const planned: Planned[] = []
  for (const tree of worktrees)
    if (!existsSync(tree.cwd))
      planned.push(
        await plan(tree).catch((error: unknown) => {
          if (error instanceof WorktreeNotRestored || error instanceof DriveNotConnected) throw error
          throw new WorktreeNotRestored(tree.cwd, inWords(error))
        }),
      )
  const made: Planned[] = []
  const branches: Planned[] = []
  const restored: RestoredWorktree[] = []
  for (const step of planned) {
    const { tree, branch, stale, from } = step
    try {
      await makeParents(tree.cwd, options.roots)
      const recorded = stale ? await keepRecorded(tree, stale) : null
      if (stale) await gitCli.worktreeRemove(tree.root, stale.path, true)
      if (from) {
        await gitCli.git(tree.root, ['branch', '--track', '--', branch, from.ref])
        branches.push(step)
      }
      // Counted before it is made, so one that stops half way is cleaned up too.
      made.push(step)
      await gitCli.worktreeAddExistingBranch(tree.root, tree.cwd, branch)
      const admin = await adminDir(tree.cwd)
      if (admin) writeOwner(join(admin, 'ramu-owner'), options.owner)
      const kept = await keptCopies(tree.root, [...options.names, basename(tree.cwd)])
      restored.push({
        repoName: tree.repoName,
        branch,
        kept: recorded && !kept.includes(recorded) ? [...kept, recorded] : kept,
      })
    } catch (error) {
      // Only what was just made here goes again: nothing else was in these folders or on these branches.
      for (const { tree: undo } of made)
        await gitCli.worktreeRemove(undo.root, undo.cwd, true).catch((e: unknown) => console.warn('Undoing:', e))
      for (const undo of branches)
        await gitCli
          .git(undo.tree.root, ['branch', '-D', '--', undo.branch])
          .catch((e: unknown) => console.warn('Undoing:', e))
      throw new WorktreeNotRestored(tree.cwd, inWords(error))
    }
  }
  return restored
}
