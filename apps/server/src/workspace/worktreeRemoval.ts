import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, rmdir, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { stopProcess } from '../ramuDaemons'
import { git, unsavedCommits, worktreePaths, worktreeRemove } from './git'

// `git worktree remove` deletes the checkout in place, which takes minutes for a large one. A restart in the middle
// leaves a checkout that reads as full of uncommitted deletions, which nothing may then remove by itself. So a checkout
// is first moved aside in one rename and unregistered, and only then deleted: whatever a restart interrupts, what is
// left is either the untouched checkout or a folder that `finishRemovals` knows it may delete.

/** Beside the worktrees, so the move is a rename on one volume; the dot keeps it out of walks for worktrees. */
const ASIDE = '.ramu-removing'

/** Which copy of Ramu moved an aside, so no other one sharing the folder ever touches it. */
const ownerTag = (owner: string) => `-own${createHash('sha256').update(owner).digest('hex').slice(0, 12)}-`
export const asideName = (name: string, owner = '') => `${name}${ownerTag(owner)}${randomUUID()}`

/** Moves under way, which `finishRemovals` leaves to whoever started them. */
const busy = new Set<string>()
let deletions: Promise<void> = Promise.resolve()

/** Asides queued for deletion, so a later pass does not queue one again while it waits its turn. */
const queued = new Set<string>()
/** Asides whose deletion failed, how often, and when each may be tried again. A restart starts over. */
const failed = new Map<string, { tries: number; retryAt: number }>()
const MAX_TRIES = 5
const FIRST_RETRY_MS = 10 * 60_000

/**
 * Deletes a folder tree. Under Electron, Node's `fs` reads a `.asar` file as a folder (an Electron checkout holds
 * `default_app.asar`), so a recursive `rm` leaves it behind and fails with ENOTEMPTY on every try. The system `rm`
 * does not know asar, so it goes first where there is one; `fs` is the fallback. Files in a folder that cannot be
 * written, as a Go module cache is kept, go once the folder can.
 */
export async function deleteTree(path: string): Promise<void> {
  if (process.platform !== 'win32') {
    const gone = () =>
      run('rm', ['-rf', '--', path]).then(
        () => !existsSync(path),
        () => false,
      )
    if (await gone()) return
    await run('chmod', ['-R', 'u+rwX', path]).catch(() => {})
    if (await gone()) return
  }
  await rm(path, { recursive: true, force: true })
}

/** One line of an error: a deletion's own message and stack repeat the path many times over. */
const shortError = (error: unknown) =>
  (error as NodeJS.ErrnoException | null)?.code ?? String((error as Error | null)?.message ?? error).split('\n')[0]

/** One at a time, so several removals at once do not swamp the disk. */
function deleteLater(path: string, now = Date.now()): void {
  if (queued.has(path)) return
  queued.add(path)
  deletions = deletions
    .then(() => deleteTree(path))
    .then(() => {
      failed.delete(path)
      return rmdir(dirname(path)).catch(() => {})
    })
    .catch((error: unknown) => {
      const tries = (failed.get(path)?.tries ?? 0) + 1
      const wait = FIRST_RETRY_MS * 3 ** (tries - 1)
      failed.set(path, { tries, retryAt: now + wait })
      const next = tries < MAX_TRIES ? `next try in ${Math.round(wait / 60_000)} min` : 'left until Ramu restarts'
      console.error(`Could not delete the removed worktree ${basename(path)} (${shortError(error)}); ${next}.`)
    })
    .finally(() => queued.delete(path))
}

/** Whether an aside that failed before may be tried now; one that keeps failing is left until a restart. */
function due(path: string, now: number): boolean {
  const last = failed.get(path)
  return !last || (last.tries < MAX_TRIES && now >= last.retryAt)
}

/** Waits for the deletions under way, for tests. */
export const removalsSettled = () => deletions

const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** The managed folder that holds `path`, resolved, or null for a checkout kept somewhere else. */
async function rootOf(path: string, roots: readonly string[]) {
  const parent = await realpath(dirname(path)).catch(() => null)
  if (!parent) return null
  for (const root of roots) {
    const real = await realpath(root).catch(() => null)
    if (real && inside(real, join(parent, basename(path)))) return { root: real, path: join(parent, basename(path)) }
  }
  return null
}

/** The folder Git keeps for this linked worktree, or null when `path` is not one. */
export async function adminDir(path: string) {
  const link = await readFile(join(path, '.git'), 'utf8').catch(() => '')
  const dir = /^gitdir: (.+?)\r?\n?$/.exec(link)?.[1]
  return dir ? resolve(path, dir) : null
}

/** What `git worktree remove` refuses without `--force`, and commits only a detached HEAD holds. */
async function refuseUnsaved(path: string, admin: string) {
  if (existsSync(join(admin, 'modules'))) throw new Error(`Not removed: ${path} contains submodules.`)
  const changes = await git(path, ['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none'])
  if (changes.trim()) throw new Error(`Not removed: ${path} contains modified or untracked files.`)
  if (!(await git(path, ['branch', '--show-current'])).trim() && (await unsavedCommits(path)))
    throw new Error(`Not removed: ${path} has commits no branch holds.`)
}

/** Removes folders left empty above a removed worktree, never `root` itself. */
async function removeEmptyParents(root: string, path: string) {
  for (let dir = dirname(path); inside(root, dir); dir = dirname(dir))
    if (
      !(await rmdir(dir).then(
        () => true,
        () => false,
      ))
    )
      return
}

const run = promisify(execFile)
const STOP_WAIT_MS = 1500

/**
 * Stops programs kept inside a removed checkout whose starter has exited, such as a test service an interrupted run
 * left there. One still run by something is left alone. macOS and Linux.
 */
async function stopOrphansIn(path: string) {
  if (process.platform === 'win32') return
  const { stdout } = await run('ps', ['-axww', '-o', 'pid=,ppid=,command='], { maxBuffer: 16_000_000 }).catch(() => ({
    stdout: '',
  }))
  const orphans = stdout.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+1\s+(.*)$/.exec(line)
    const pid = Number(match?.[1])
    return match?.[2]!.startsWith(`${path}${sep}`) && pid !== process.pid ? [pid] : []
  })
  await Promise.all(orphans.map((pid) => stopProcess(pid, STOP_WAIT_MS).catch(() => {})))
}

/**
 * Removes a worktree and keeps its branch. It refuses a checkout with changes unless `discardChanges` says to lose them,
 * and a locked one always. Safe to repeat: a worktree already gone is only unregistered. Returns once the checkout is
 * gone from its path and from Git; its files are deleted after.
 */
export async function removeWorktree(
  repoRoot: string,
  path: string,
  options: { roots: readonly string[]; discardChanges?: boolean; owner?: string },
): Promise<void> {
  const discard = options.discardChanges === true
  if (!existsSync(path)) {
    if ((await worktreePaths(repoRoot)).includes(path)) await worktreeRemove(repoRoot, path, true)
    return
  }
  const place = await rootOf(path, options.roots)
  const admin = await adminDir(path)
  // Anything unusual is Git's to remove, or to refuse in its own words.
  if (!place || !admin || existsSync(join(admin, 'locked'))) return worktreeRemove(repoRoot, path, discard)
  if (!discard) await refuseUnsaved(path, admin)

  const holding = join(place.root, ASIDE)
  const aside = join(holding, asideName(basename(path), options.owner))
  busy.add(aside)
  try {
    await mkdir(holding, { recursive: true })
    // Another volume, or a file held open on Windows.
    const moved = await rename(place.path, aside).then(
      () => true,
      () => false,
    )
    if (!moved) return await worktreeRemove(repoRoot, path, discard)
    try {
      // With its folder gone, Git only forgets this one worktree.
      await worktreeRemove(repoRoot, place.path, true)
    } catch (error) {
      await rename(aside, place.path)
      throw error
    }
    await stopOrphansIn(place.path)
    deleteLater(aside)
  } finally {
    busy.delete(aside)
  }
  await removeEmptyParents(place.root, place.path)
}

/** Unregisters a moved checkout whose removal stopped before Git was told. */
async function unregister(aside: string) {
  const admin = await adminDir(aside)
  if (!admin) return
  const link = (await readFile(join(admin, 'gitdir'), 'utf8').catch(() => '')).trim()
  if (!link) return
  const original = dirname(resolve(admin, link))
  // A worktree made at that path since is another one.
  if (existsSync(original)) return
  await git(dirname(dirname(admin)), ['worktree', 'remove', '--force', '--', original])
}

/** Empty folders older than this are ones no thread is being set up in. */
const EMPTY_FOR_MS = 60 * 60_000

/**
 * Finishes removals a restart interrupted, and drops the empty `<project>/<thread>` folders removals leave. Only what
 * `owner` moved aside is deleted, with its retries and permission fixes; folders are otherwise removed only when empty.
 * An aside another copy moved, or one from before asides named their copy, stays as it is.
 */
export async function finishRemovals(roots: readonly string[], now = Date.now(), owner = ''): Promise<void> {
  const subfolders = async (dir: string) =>
    (await readdir(dir, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => join(dir, entry.name))
  const dropIfEmpty = async (dir: string) => {
    const info = await stat(dir).catch(() => null)
    if (info && now - info.mtimeMs >= EMPTY_FOR_MS) await rmdir(dir).catch(() => {})
  }
  for (const root of roots) {
    const holding = join(root, ASIDE)
    // A link here would lead the deletion somewhere else.
    if ((await lstat(holding).catch(() => null))?.isDirectory()) {
      for (const name of await readdir(holding)) {
        const aside = join(await realpath(holding), name)
        if (!name.includes(ownerTag(owner)) || busy.has(aside) || queued.has(aside) || !due(aside, now)) continue
        await unregister(aside).catch((error: unknown) =>
          console.error(`Could not make Git forget the removed worktree ${name} (${shortError(error)}).`),
        )
        deleteLater(aside, now)
      }
      await rmdir(holding).catch(() => {})
    }
    for (const project of await subfolders(root)) {
      for (const thread of await subfolders(project)) await dropIfEmpty(thread)
      await dropIfEmpty(project)
    }
  }
}
