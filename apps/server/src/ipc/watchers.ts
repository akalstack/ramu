import { readFileSync, watch, type FSWatcher } from 'node:fs'
import { join, resolve } from 'node:path'
import { GitStateCache, type GitChange } from '../workspace/gitState'
import { ProjectConfigWatchers } from '../workspace/projectConfigWatchers'

/**
 * Folders tools fill on their own: an install or a build writes thousands of files there, and each change would wake
 * every open view to re-read Git status and folders. Names that are as often source (build, out) are still watched.
 */
const GENERATED = new Set([
  'node_modules',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.parcel-cache',
  '.gradle',
  '__pycache__',
  '.venv',
  'target',
  'dist',
  'coverage',
])
export const generated = (path: string) => path.split('/').some((part) => GENERATED.has(part))

/** What a change inside a Git directory means for the cached Git state, or null for what it never reads (objects, logs). */
export function gitDirChange(path: string): GitChange | null {
  if (path === 'index') return 'tree'
  if (REF_FILES.has(path) || path.startsWith('refs/') || /^worktrees\/[^/]+\/HEAD$/.test(path)) return 'refs'
  return null
}
// `config` holds each branch's upstream; a linked worktree's HEAD shows in the main checkout's branch list.
const REF_FILES = new Set(['HEAD', 'packed-refs', 'FETCH_HEAD', 'MERGE_HEAD', 'config'])

/**
 * A linked worktree's own Git directory (its HEAD and index) and the repository's common one (the refs), which lie
 * outside the checkout, so its recursive watcher never sees them.
 */
function linkedGitDirs(cwd: string): { gitDir: string; commonDir: string } | null {
  let text: string
  try {
    text = readFileSync(join(cwd, '.git'), 'utf8')
  } catch {
    // A `.git` folder (or none): everything is inside the checkout.
    return null
  }
  const target = /^gitdir:\s*(.+)$/m.exec(text)?.[1]?.trim()
  if (!target) return null
  const gitDir = resolve(cwd, target)
  try {
    return { gitDir, commonDir: resolve(gitDir, readFileSync(join(gitDir, 'commondir'), 'utf8').trim()) }
  } catch {
    // A submodule's Git directory is its own common directory.
    return { gitDir, commonDir: gitDir }
  }
}

interface Watched {
  watchers: FSWatcher[]
  timers: Map<string, NodeJS.Timeout>
}

/**
 * One recursive watcher per canonical checkout. Tasks lease a checkout; the watcher is shared by every task
 * leasing it and closed (with its pending notifications) when the last lease is released. Changes also feed the
 * checkout's cached Git state (`git`), including ref changes that no client is sent `fs:changed` for.
 */
export class FileWatchers {
  readonly projectConfigs: ProjectConfigWatchers
  readonly git: GitStateCache
  private watchers = new Map<string, Watched>()
  private leases = new Map<string, Set<string>>()
  constructor(private send: (channel: string, payload: unknown) => void) {
    this.projectConfigs = new ProjectConfigWatchers(() => send('workspace:changed', {}))
    this.git = new GitStateCache((cwd, revision, parts) => send('git:state', { cwd, revision, parts }))
  }

  /** Number of open checkout watchers. */
  get size() {
    return this.watchers.size
  }

  /** Watches `cwd` on behalf of `owner` (a task id). Repeated calls by the same owner are idempotent. */
  ensure(cwd: string, owner = '') {
    const owners = this.leases.get(cwd) ?? new Set<string>()
    owners.add(owner)
    this.leases.set(cwd, owners)
    if (this.watchers.has(cwd)) return
    const entry: Watched = { watchers: [], timers: new Map() }
    try {
      const watcher = watch(cwd, { recursive: true }, (_event, filename) => {
        if (!filename) return
        const path = filename.toString().split('\\').join('/')
        if (path.startsWith('.git/')) {
          const change = gitDirChange(path.slice('.git/'.length))
          if (change) this.git.changed(cwd, change)
          // Clients are told only of the index and HEAD (staging, commits, external branch switches).
          if (path === '.git/index' || path === '.git/HEAD') this.notify(cwd, entry, path)
          return
        }
        if (generated(path)) return
        // The folder's own event carries nothing: the files inside it report their changes themselves.
        if (path !== '.git') this.git.changed(cwd, 'tree')
        this.notify(cwd, entry, path)
      })
      // A watched folder that disappears or becomes unreadable must not keep a dead entry alive.
      watcher.on('error', () => this.dispose(cwd))
      entry.watchers.push(watcher)
    } catch {
      // Watching is best-effort; saves still refuse to overwrite changed files.
      return
    }
    this.watchers.set(cwd, entry)
    this.git.watch(cwd)
    const linked = linkedGitDirs(cwd)
    if (!linked) return
    const follow = (dir: string, recursive: boolean, changeOf: (path: string) => GitChange | null) => {
      try {
        const watcher = watch(dir, { recursive }, (_event, filename) => {
          const path = filename?.toString().split('\\').join('/')
          const change = path ? changeOf(path) : null
          if (!change) return
          this.git.changed(cwd, change)
          if (dir === linked.gitDir && (path === 'index' || path === 'HEAD')) this.notify(cwd, entry, `.git/${path}`)
        })
        watcher.on('error', () => watcher.close())
        entry.watchers.push(watcher)
      } catch {
        // A Git directory that cannot be watched leaves this checkout's refs to the explicit refresh.
      }
    }
    follow(linked.gitDir, false, gitDirChange)
    if (linked.commonDir !== linked.gitDir) follow(linked.commonDir, false, gitDirChange)
    follow(join(linked.commonDir, 'refs'), true, () => 'refs')
  }

  /** Tells clients `path` changed once it has been quiet for a moment. */
  private notify(cwd: string, entry: Watched, path: string) {
    clearTimeout(entry.timers.get(path))
    entry.timers.set(
      path,
      setTimeout(() => {
        entry.timers.delete(path)
        this.send('fs:changed', { cwd, path })
      }, 100),
    )
  }

  /** Drops `owner`'s leases; checkouts nobody else leases stop being watched. */
  release(owner: string) {
    for (const [cwd, owners] of [...this.leases]) {
      if (!owners.delete(owner)) continue
      if (owners.size === 0) this.dispose(cwd)
    }
  }

  private dispose(cwd: string) {
    this.leases.delete(cwd)
    const entry = this.watchers.get(cwd)
    if (!entry) return
    this.watchers.delete(cwd)
    for (const timer of entry.timers.values()) clearTimeout(timer)
    entry.timers.clear()
    for (const watcher of entry.watchers) watcher.close()
    this.git.unwatch(cwd)
  }

  close() {
    this.projectConfigs.close()
    this.git.close()
    for (const cwd of [...this.watchers.keys()]) this.dispose(cwd)
    this.leases.clear()
  }
}
