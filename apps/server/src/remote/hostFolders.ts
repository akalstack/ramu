import { eachLimited } from '../eachLimited'
import { mkdir, readdir, realpath, rm, stat } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { homedir } from 'node:os'
import {
  folderName,
  isSystemFolder,
  type HostFolder,
  type HostFolderListing,
  type HostPlace,
} from '@ramu/shared/workspace/hostFolders'
import { spawn, type ChildProcess } from 'node:child_process'
import { hostDrives, withDeadline } from './hostDrives'
import { alternateCloneUrl, cloneServer, transportOf, transportRefusal, type CloneTransport } from './cloneTransport'

/** A Git checkout keeps `.git` as a folder, or as a file in a linked worktree or submodule. */
const isRepository = (path: string) =>
  stat(join(path, '.git')).then(
    () => true,
    () => false,
  )

const within = (root: string, path: string) => {
  const rel = relative(root, path)
  return !rel || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}
/** How far a running clone has got, as Git reports it. `percent` is null until Git says. */
export interface CloneProgress {
  phase: string
  percent: number | null
  running: boolean
  /** The transport the clone is using now. */
  transport?: CloneTransport
  /** The first transport was refused and the clone went on over the other one. */
  fellBack?: boolean
}
/** How long a clone that fell back keeps its outcome, for the client's last read. */
const FINISHED_MS = 60_000

/** What the host knows about reaching Git servers: saved HTTPS sign-ins and the transport that last worked. */
export interface CloneTransports {
  /** Git environment carrying the signed-in credentials for an HTTPS address; null to use the host's own helpers. */
  httpsCredentials(url: string): Promise<Record<string, string> | null>
  remembered(server: string): CloneTransport | undefined
  remember(server: string, transport: CloneTransport): void
}
/** A client-chosen id for one clone, so its progress can be read and it can be cancelled. */
export const CLONE_ID = /^[A-Za-z0-9_-]{8,64}$/
const PROGRESS =
  /(Counting objects|Compressing objects|Receiving objects|Resolving deltas|Updating files)[^:]*:\s+(\d+)%/
/** A clone that stops reporting for this long is abandoned; a slow, steady one is not. */
const CLONE_IDLE_MS = 120_000

/** The most folders one listing offers, and how many are looked at at once. */
const MAX_LISTED = 2000
const LIST_CONCURRENCY = 16
/** A folder that takes longer than this to look at is left out of its listing. */
const ENTRY_MS = 1500
/** How many project folders the picker's places offer. */
const MAX_PROJECT_PLACES = 8
/** A folder search looks this deep below each place, at this many folders at most, and answers with this many. */
const SEARCH_DEPTH = 4
const SEARCH_VISITS = 4000
const SEARCH_RESULTS = 40
/** Folders a project never sits in, and that are large enough to slow a search down. */
const SEARCH_SKIP = new Set([
  'node_modules',
  'Library',
  'Applications',
  'System',
  'Volumes',
  'proc',
  'dev',
  'vendor',
  'target',
  'dist',
  'build',
  'Pods',
  'DerivedData',
])

/** `~` and `~/…` are the host's home folder, so a typed path can start there. */
const expandHome = (path: string) => (/^~(?=$|[\\/])/.test(path) ? homedir() + path.slice(1) : path)

/** A failed look at a folder, said so a person knows what to change. */
const unreadable = (path: string, error: unknown): Error => {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') return new Error(`There is no folder at ${path} on the host`)
  if (code === 'EACCES' || code === 'EPERM') return new Error(`The host can't open ${path}. Its user has no access.`)
  return new Error(`The host can't open ${path}`, { cause: error })
}

interface RunningClone {
  progress: CloneProgress
  cancelled: boolean
  cancel(): void
}
export type GitSpawner = (args: string[], env?: Record<string, string>) => ChildProcess

export class HostFolders {
  private readonly clones = new Map<string, RunningClone>()
  private readonly finished = new Map<string, CloneProgress>()
  constructor(
    private projectRoots: () => string[],
    private readonly spawnGit: GitSpawner = (args, env) =>
      spawn('git', args, {
        env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: '0' },
        stdio: ['ignore', 'ignore', 'pipe'],
      }),
    private readonly idleMs = CLONE_IDLE_MS,
    private readonly entryMs = ENTRY_MS,
    private readonly transports?: CloneTransports,
  ) {}
  cloneProgress(cloneId: string): CloneProgress | null {
    return this.clones.get(cloneId)?.progress ?? this.finished.get(cloneId) ?? null
  }
  /** Stops a running clone and removes the folder it was filling. False when no such clone is running. */
  cancelClone(cloneId: string): boolean {
    const running = this.clones.get(cloneId)
    if (!running) return false
    running.cancel()
    return true
  }
  /**
   * `RAMU_BROWSE_ROOTS` holds the folder calls to those folders. Without it they reach every folder the host's user can
   * read, as a native folder dialog on the host would; the device asking is already an owner of this host.
   */
  private async confinement(): Promise<string[] | null> {
    const configured = process.env.RAMU_BROWSE_ROOTS?.split(delimiter).filter(Boolean)
    return configured ? [...new Set(await Promise.all(configured.map((root) => realpath(root))))] : null
  }
  private async check(path: string, confine?: string[] | null) {
    const wanted = expandHome(path)
    if (!isAbsolute(wanted) || wanted.includes('\0')) throw new Error('Choose an absolute host folder path')
    const actual = await realpath(wanted).catch((error: unknown) => {
      throw unreadable(wanted, error)
    })
    const roots = confine === undefined ? await this.confinement() : confine
    if (roots && !roots.some((root) => within(root, actual)))
      throw new Error('This folder is outside the host browse roots')
    if (!(await stat(actual)).isDirectory()) throw new Error(`${wanted} is a file, not a folder`)
    return actual
  }
  /**
   * Where the picker starts: the home folder, the computer's root and each mounted drive, then the project folders.
   * Each is looked at with a deadline, so an absent network volume cannot hold the list up; one that is gone, slow
   * or outside the browse roots is left out, and a place reached twice is listed once.
   */
  async places(): Promise<HostPlace[]> {
    const confine = await this.confinement()
    const home = homedir()
    const candidates: HostPlace[] = [
      { kind: 'home', name: folderName(home), path: home },
      ...(await hostDrives()),
      ...this.projectRoots()
        .slice(0, MAX_PROJECT_PLACES)
        .map((path): HostPlace => ({ kind: 'project', name: folderName(path), path })),
    ]
    const checked = await Promise.all(
      candidates.map((place) =>
        withDeadline(this.check(place.path, confine), this.entryMs).then(
          (path) => ({ ...place, path }),
          () => null,
        ),
      ),
    )
    const seen = new Set<string>()
    return checked.filter((place): place is HostPlace => {
      if (!place || seen.has(place.path)) return false
      seen.add(place.path)
      return true
    })
  }
  async list(path: string): Promise<HostFolderListing> {
    const roots = await this.confinement()
    const actual = await this.check(path, roots)
    const entries = (
      await readdir(actual, { withFileTypes: true }).catch((error: unknown) => {
        throw unreadable(actual, error)
      })
    )
      // Hidden folders (.git, .cache, .config) are never where a project starts, and they crowd the list.
      .filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && !entry.name.startsWith('.'))
      .slice(0, MAX_LISTED)
    // A home folder holds protected, network and cloud-synced folders that can stall a lookup; checking them
    // together, each with a deadline, keeps the list answering at once instead of after the slowest one.
    const folders: HostFolder[] = []
    await eachLimited(entries, LIST_CONCURRENCY, async (entry) => {
      const candidate = join(actual, entry.name)
      const repo = await withDeadline(
        this.check(candidate, roots).then(() => isRepository(candidate)),
        this.entryMs,
      ).catch(() => null)
      // Inaccessible, slow and symlink-escaping folders are not offered.
      if (repo !== null) folders.push({ name: entry.name, path: candidate, repo })
    })
    const up = dirname(actual)
    return {
      path: actual,
      parent: up === actual || (roots && !roots.some((root) => within(root, up))) ? null : up,
      repo: await isRepository(actual),
      system: isSystemFolder(actual, process.platform),
      folders: folders.sort((a, b) => a.name.localeCompare(b.name)),
    }
  }
  /**
   * Folders whose name contains `query`, below the host's home and project folders: repositories first, then the
   * shallowest, so `ramu` finds `~/Projects/ramu` without browsing to it. Bounded in depth, folders looked at and
   * time; hidden and dependency folders are skipped.
   */
  async search(query: string, deadlineMs = 4_000): Promise<HostFolder[]> {
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    const roots = await this.confinement()
    const starts = (await this.places()).filter((place) => place.kind === 'home' || place.kind === 'project')
    const queue = starts.map((place) => ({ path: place.path, depth: 0 }))
    const seen = new Set(queue.map((entry) => entry.path))
    const found: (HostFolder & { depth: number })[] = []
    const stopAt = Date.now() + deadlineMs
    let visits = 0
    while (queue.length && visits < SEARCH_VISITS && Date.now() < stopAt) {
      const batch = queue.splice(0, LIST_CONCURRENCY)
      await Promise.all(
        batch.map(async ({ path, depth }) => {
          visits++
          const entries = await withDeadline(readdir(path, { withFileTypes: true }), this.entryMs).catch(() => [])
          for (const entry of entries) {
            if (!entry.isDirectory() || entry.name.startsWith('.') || SEARCH_SKIP.has(entry.name)) continue
            const child = join(path, entry.name)
            if (seen.has(child) || (roots && !roots.some((root) => within(root, child)))) continue
            seen.add(child)
            if (entry.name.toLowerCase().includes(needle))
              found.push({ name: entry.name, path: child, repo: await isRepository(child), depth: depth + 1 })
            if (depth + 1 < SEARCH_DEPTH) queue.push({ path: child, depth: depth + 1 })
          }
        }),
      )
    }
    const exact = (folder: HostFolder) => (folder.name.toLowerCase() === needle ? 0 : 1)
    return found
      .sort(
        (a, b) =>
          Number(b.repo) - Number(a.repo) || exact(a) - exact(b) || a.depth - b.depth || a.name.localeCompare(b.name),
      )
      .slice(0, SEARCH_RESULTS)
      .map(({ name, path, repo }) => ({ name, path, repo }))
  }
  async create(parent: string, name: string) {
    if (!name.trim() || name === '.' || name === '..' || /[\\/\0]/.test(name) || name.length > 200)
      throw new Error('Use a single folder name')
    const root = await this.check(parent)
    const path = join(root, name.trim())
    await mkdir(path)
    return this.check(path)
  }
  async inspect(path: string) {
    return this.check(path)
  }
  async clone(parent: string, name: string, url: string, cloneId?: string) {
    if (!/^(https?:\/\/|ssh:\/\/|git@)/.test(url) || /[\r\n\0]/.test(url))
      throw new Error('Use an HTTPS or SSH Git repository URL')
    if (cloneId !== undefined && (!CLONE_ID.test(cloneId) || this.clones.has(cloneId)))
      throw new Error('That clone is already running')
    // Do not accept embedded HTTPS passwords, which would persist in the Git remote.
    if (/^https?:/.test(url)) {
      const parsed = new URL(url)
      if (parsed.password || parsed.username)
        throw new Error('Use credentials configured on the host instead of embedding them in a URL')
    }
    const path = await this.create(parent, name)
    const progress: CloneProgress = { phase: 'Starting', percent: null, running: true, transport: transportOf(url) }
    const running: RunningClone = {
      progress,
      cancelled: false,
      cancel: () => {
        running.cancelled = true
      },
    }
    if (cloneId) {
      this.finished.delete(cloneId)
      this.clones.set(cloneId, running)
    }
    const server = cloneServer(url)
    const alternate = alternateCloneUrl(url)
    // The transport that worked for this server last time goes first, so a host without SSH keys stops trying SSH.
    const remembered = server ? this.transports?.remembered(server) : undefined
    const first = alternate && remembered && remembered !== transportOf(url) ? alternate : url
    const second = first === url ? alternate : url
    try {
      let outcome = await this.attempt(first, path, running)
      let used = first
      // At most one fallback, and only when the transport itself refused: never a loop between the two.
      if (outcome.kind === 'refused' && second && !running.cancelled) {
        progress.phase = transportOf(second) === 'https' ? 'Retrying over HTTPS' : 'Retrying over SSH'
        progress.percent = null
        progress.transport = transportOf(second)
        progress.fellBack = true
        outcome = await this.attempt(second, path, running)
        used = second
      }
      if (running.cancelled) {
        // A deliberate cancel leaves nothing behind; a failure keeps the folder for inspection.
        await rm(path, { recursive: true, force: true }).catch(() => {})
        throw new Error('Clone cancelled')
      }
      if (outcome.kind !== 'done')
        throw new Error(
          'Clone failed. Check the URL and Git credentials on the host. The destination folder was kept for inspection.',
        )
      if (server) this.transports?.remember(server, transportOf(used))
      if (cloneId && progress.fellBack) {
        // Read once more by the client after the clone returns, to say which transport worked.
        this.finished.set(cloneId, {
          phase: transportOf(used) === 'https' ? 'Cloned over HTTPS' : 'Cloned over SSH',
          percent: null,
          running: false,
          transport: transportOf(used),
          fellBack: true,
        })
        setTimeout(() => this.finished.delete(cloneId), FINISHED_MS).unref?.()
      }
      return path
    } finally {
      progress.running = false
      if (cloneId) this.clones.delete(cloneId)
    }
  }

  /** One `git clone` into `path`, with HTTPS credentials from the host's saved sign-in when it has one. */
  private async attempt(
    url: string,
    path: string,
    running: RunningClone,
  ): Promise<{ kind: 'done' } | { kind: 'refused' } | { kind: 'failed' }> {
    const env = transportOf(url) === 'https' ? await this.transports?.httpsCredentials(url).catch(() => null) : null
    if (running.cancelled) return { kind: 'failed' }
    const child = this.spawnGit(['clone', '--progress', '--', url, path], env ?? undefined)
    const { progress } = running
    let idle: ReturnType<typeof setTimeout> | undefined
    const watch = () => {
      clearTimeout(idle)
      idle = setTimeout(() => child.kill('SIGTERM'), this.idleMs)
    }
    running.cancel = () => {
      running.cancelled = true
      child.kill('SIGTERM')
    }
    watch()
    let buffer = ''
    let errors = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      watch()
      errors = (errors + chunk.toString()).slice(-8000)
      // Git redraws a progress line with carriage returns; read the latest complete one.
      buffer = (buffer + chunk.toString()).slice(-4000)
      const lines = buffer.split(/[\r\n]+/)
      for (const line of lines.slice(0, -1).reverse()) {
        const match = PROGRESS.exec(line)
        if (match) {
          progress.phase = match[1]!
          progress.percent = Number(match[2])
          break
        }
      }
    })
    const code = await new Promise<number | null>((resolve) => {
      child.once('error', () => resolve(-1))
      child.once('close', (exit) => resolve(exit))
    })
    clearTimeout(idle)
    if (code === 0) return { kind: 'done' }
    return transportRefusal(errors) ? { kind: 'refused' } : { kind: 'failed' }
  }
}
