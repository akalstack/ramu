import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { lstat, readFile, readdir, rm } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import {
  buildCacheDirs,
  isCriticalDisk,
  isLowDisk,
  isSafeToFree,
  isLeftoverItem,
  isScratchpadItem,
  isUnlinkedItem,
  freedBytes,
  UNLINKED,
  LEFTOVER,
  parseDu,
  preselected,
  reclaimable,
  selectedBytes,
  STORAGE_CATEGORY_LABEL,
  fullestFirst,
  type LowDisk,
  type ReclaimLimits,
  type StorageCategory,
  type StorageDiskUse,
  type StorageFreeResult,
  type StorageItem,
  type StorageSnapshot,
  SCRATCHPAD_KEEP_MS,
  type StorageThreadState,
  type StorageUse,
  type StorageWork,
} from '@ramu/shared/storage'
import { hostDisks, type DiskReading, type Disks } from './disks'
import { onlyCopy } from './onlyCopy'
import { foldersInUse, type LooseFolder } from './worktreeOwners'
import { checkpointCommit, snapshotTree } from '../workspace/checkpointRefs'
import { git } from '../workspace/git'
import * as gitCli from '../workspace/git'
import { folderBytes } from './threadCleanup'
import { ownerName, type Claim } from '../workspace/ownership'
import { deleteTree, finishRemovals, removeWorktree } from '../workspace/worktreeRemoval'
import { ownEntries, skillExportRoot } from '../workspace/threadFolder'
import type { UnlinkedFolder } from '../workspace/projectFolder'

const run = promisify(execFile)

/** A thread with worktrees of its own, as storage sees it. */
export interface StorageThread {
  taskId: string
  title: string
  projectId: string
  projectName: string
  archived: boolean
  done: boolean
  /** Working now, or running commands: its folders are in use. */
  busy: boolean
  /** Another thread shares its worktrees, so removing them is that thread's loss too. */
  shared: boolean
  /** When someone last wrote in it, so reclaim waits for a thread that just finished. */
  lastActiveAt: number
  pinned: boolean
  /** The person chose Keep for it. */
  kept: boolean
  /** Its pull request is still open: review comments and failed checks are answered in its worktree. */
  pullRequestOpen?: boolean
  worktrees: { cwd: string }[]
}

/** A thread that has a scratchpad, as storage sees it. */
export interface StorageScratchpadThread {
  title: string
  projectId: string
  projectName: string
  state: 'archived' | 'done' | 'active'
  busy: boolean
  /** Pinned or kept. */
  held: boolean
  lastActiveAt: number
}

export interface StorageHost {
  userData: string
  /** The default worktrees folder. */
  worktreesRoot: string
  /** The folders of the added repositories, whose disks are shown too. */
  repositories?(): string[]
  /** Tells which disk a folder is on; the host's own when not given. */
  disks?: Pick<Disks, 'of' | 'away'>
  /** The threads that made worktrees Ramu has no record of, by folder, for those that can be told. */
  worktreeMakers?(folders: readonly LooseFolder[]): Promise<Map<string, string>>
  /** The worktrees an open thread uses, by folder, with that thread's title. */
  worktreeUses?(paths: readonly string[]): Promise<Map<string, string>>
  /** The folders a running program uses; null where that cannot be told. */
  foldersInUse?(paths: readonly string[]): Promise<Set<string> | null>
  /** Every worktrees folder, the default one and those on other volumes; the default alone when not given. */
  worktreeRoots?(): string[]
  trashRoot: string
  /** Folders in the Ramu folder that no project or thread is linked to. */
  unlinkedFolders?(): Promise<UnlinkedFolder[]>
  /** Moves those to the trash, checked again first; returns why any stayed, by path. */
  trashUnlinked?(folders: readonly UnlinkedFolder[]): Promise<Map<string, string>>
  /** Folders Ramu keeps beside its worktrees, such as the lander's checkouts, counted as caches. */
  otherCaches(): string[]
  threads(): StorageThread[]
  /** Removes the thread's worktrees and keeps the thread; `force` removes them with changes, already kept in Git. */
  releaseWorktrees(taskId: string, force: boolean): Promise<boolean>
  /** Whose a worktree is. Other copies of Ramu can share the worktree folders. */
  worktreeClaim(cwd: string): Promise<Claim>
  /** Whose a scratchpad folder is, by its name. */
  scratchpadClaim(name: string): Claim
  emptyTrash(): Promise<void>
  limits(): ReclaimLimits
  /** Attachments a thread that is not finished, or is pinned, kept or working, still shows. */
  attachmentsInUse(): Promise<Set<string>>
  /** The folder holding every thread's scratchpad, one folder per thread id; absent where there are none. */
  scratchpadRoot?: string
  /**
   * Every thread by id, for the scratchpads and the worktrees agents made; a scratchpad whose id is missing belonged to
   * a deleted thread.
   */
  scratchpadThreads?(): Map<string, StorageScratchpadThread>
  /** A command still runs from the thread's scratchpad. */
  scratchpadInUse?(taskId: string): boolean
  removeScratchpad?(taskId: string): Promise<void>
  /** Scratchpads another open thread uses, by the folder's thread, with that open thread's title. */
  scratchpadUses?(): Promise<Map<string, string>>
  /** Told after each measurement, so Needs you and the line for room follow the disk. */
  changed?(): void
}

/** Figures are measured again once this old when someone looks, and at most this often while the disk is low. */
const STALE_MS = 10 * 60_000
const LOW_REMEASURE_MS = 30 * 60_000
const DISK_FRESH_MS = 5000
const DISK_CHECK_MS = 60_000
/** While Free up space removes, the threads are read again this often, so one that just started working is seen. */
const THREADS_FRESH_MS = 1000
/** A thread's folder without a worktree is left over once nothing in it changed for this long. */
const LEFTOVER_AFTER_MS = 7 * 86_400_000
/** A download written to more recently than this may still be under way. */
const PARTIAL_FRESH_MS = 3_600_000
const DU_TIMEOUT_MS = 5 * 60_000
/** How often Ramu frees finished threads' caches and worktrees by itself, and how often while the disk is low. */
const RECLAIM_EVERY_MS = 60 * 60_000
const LOW_RECLAIM_EVERY_MS = 15 * 60_000
/** Logs rotated away, such as `background.log.1`; the current log is open and stays. */
const ROTATED_LOG = /\.log\.\d+$/
const LOG = /\.log(\.\d+)?$/
const VIDEO = new Set(['.mp4', '.webm', '.mov', '.m4v'])
const PICTURE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
/** Chromium's caches in the app's data folder; in use while the app runs, so only counted. */
const APP_CACHES = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GraphiteDawnCache',
  'GPUPersistentCache',
  'host-browser',
]

/** Whether `path` is strictly inside `root`. */
export const strictlyInside = (path: string, root: string) => {
  const rel = relative(root, path)
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel)
}

/** Sizes of folders and files, with `du` where there is one, at low priority so a big tree does not slow the agents. */
async function sizes(paths: string[]): Promise<Map<string, number>> {
  if (!paths.length) return new Map()
  if (process.platform !== 'win32') {
    const args = ['-sk', ...paths]
    for (const [command, prefix] of [
      ['nice', ['-n', '15', 'du']],
      ['du', []],
    ] as const)
      try {
        const { stdout } = await run(command, [...prefix, ...args], { timeout: DU_TIMEOUT_MS, maxBuffer: 8_000_000 })
        return parseDu(stdout)
      } catch (error) {
        // `du` exits non-zero when one entry is unreadable but still prints the rest.
        const out = (error as { stdout?: string }).stdout
        if (out) return parseDu(out)
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') break
      }
  }
  const out = new Map<string, number>()
  for (const path of paths) {
    const info = await lstat(path).catch(() => null)
    if (info) out.set(path, info.isDirectory() ? await folderBytes(path) : info.size)
  }
  return out
}

/** Whether HEAD is already on the default branch, here or on the remote. */
async function landed(cwd: string): Promise<boolean> {
  const head = await git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '')
  if (!head.trim()) return false
  const remoteHead = (await git(cwd, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).catch(() => '')).trim()
  for (const ref of [
    remoteHead,
    'refs/remotes/origin/main',
    'refs/remotes/origin/master',
    'refs/heads/main',
    'refs/heads/master',
  ])
    if (
      ref &&
      (await git(cwd, ['merge-base', '--is-ancestor', 'HEAD', ref]).then(
        () => true,
        () => false,
      ))
    )
      return true
  return false
}

/** Uncommitted changes first, then commits on no remote and no other branch; a folder Git cannot read counts as unsaved. */
async function workOf(cwd: string): Promise<StorageWork> {
  try {
    if ((await gitCli.status(cwd)).entries.length) return 'uncommitted'
    return (await gitCli.unsavedCommits(cwd)) ? 'unpushed' : 'saved'
  } catch {
    return 'unknown'
  }
}

/** What Ramu holds on one disk. */
type Held = Pick<StorageDiskUse, 'ramuBytes' | 'totals' | 'scratchpadBytes'>
interface Measured {
  /** By disk id. */
  held: Map<string, Held>
  items: StorageItem[]
  measuredAt: number
}
type UsedDisk = DiskReading & { uses: StorageUse[]; main: boolean }
/** Counts bytes on the disk a folder is on. */
type Count = (category: StorageCategory, bytes: number, path: string) => Promise<string>

/**
 * Whether what is installed in a folder may share its files with others: pnpm and Bun clone or link them from their
 * store, so removing one copy frees only what no other uses. Checked on macOS: of two clones of a 200 MB file, each
 * reads as 200 MB and removing one frees nothing.
 */
const sharesFiles = (cache: string) =>
  basename(cache) === 'node_modules' &&
  (existsSync(join(cache, '.modules.yaml')) ||
    ['bun.lock', 'bun.lockb'].some((name) => existsSync(join(dirname(cache), name))))

type Reason = NonNullable<StorageItem['blocked']>
/** Where the system does not say what programs use, as on Windows. One Ramu made for a thread it deleted can still go. */
const UNSURE: Reason = { text: 'Ramu cannot tell whether a program uses it' }
const OTHER_COPY: Reason = { text: 'Another copy of Ramu may be using it' }

/** Which disks are low, as one string to tell when that changes. */
const lowState = (disks: readonly UsedDisk[]) =>
  JSON.stringify(disks.flatMap(({ id, space }) => (isLowDisk(space) ? [[id, isCriticalDisk(space)]] : [])))

const WORST: StorageWork[] = ['unknown', 'uncommitted', 'unpushed', 'saved']
const worst = (works: StorageWork[]) => WORST.find((work) => works.includes(work)) ?? 'saved'

/** The folder that holds all of a thread's worktrees, so its caches are found inside it. */
const commonFolder = (paths: string[]) => {
  const parents = new Set(paths.map((path) => dirname(path)))
  return parents.size === 1 && paths.length > 1 ? [...parents][0]! : paths[0]!
}

/** The visible folders in a folder, never through a link. */
const subfolders = async (dir: string) =>
  (await readdir(dir, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => join(dir, entry.name))

/** Git worktrees under `root`, up to three levels down, which is how Ramu lays them out. */
async function worktreeFolders(root: string, depth = 3): Promise<string[]> {
  const found: string[] = []
  const walk = async (dir: string, level: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    if (entries.some((entry) => entry.name === '.git' && entry.isFile())) {
      found.push(dir)
      return
    }
    if (level >= depth) return
    for (const entry of entries)
      if (entry.isDirectory() && !entry.name.startsWith('.')) await walk(join(dir, entry.name), level + 1)
  }
  await walk(root, 0)
  return found
}

/**
 * What Ramu holds on the host's disks, measured in the background with `du` and kept, because a large worktree takes a
 * while to read: a look returns the last figures at once and starts a new measurement when they are old. Free up space
 * removes only items from the last measurement, by id, after checking each again, and only inside Ramu's own folders.
 */
export class StorageService {
  private last: Measured = { held: new Map(), items: [], measuredAt: 0 }
  private measuring: Promise<void> | null = null
  private disks: { at: number; value: UsedDisk[] } | null = null
  private readingDisks: Promise<UsedDisk[]> | null = null
  private timer?: NodeJS.Timeout
  private reclaiming: Promise<StorageFreeResult | null> | null = null
  /** The first reclaim waits a few minutes after start, so a restart does not race threads resuming their work. */
  private reclaimedAt: number
  /** While a disk is low, that disk alone is freed more often. */
  private lowReclaimedAt = 0
  /** Repositories found for leftover worktrees, by worktree folder. */
  private leftovers = new Map<string, string>()
  /** Scratchpads found to hold nobody's only copy, by folder, with what they were like then. */
  private readonly checked = new Map<string, string>()

  constructor(
    private readonly host: StorageHost,
    private readonly measureSizes: typeof sizes = sizes,
    private readonly now: () => number = Date.now,
  ) {
    this.reclaimedAt = this.now() - RECLAIM_EVERY_MS + 5 * 60_000
  }

  private worktreeRoots(): string[] {
    return this.host.worktreeRoots?.() ?? [this.host.worktreesRoot]
  }

  /** Another copy of Ramu made one of these, as happens when two copies were given the same records. */
  private async foreign(cwds: string[]): Promise<boolean> {
    return (await Promise.all(cwds.map((cwd) => this.host.worktreeClaim(cwd)))).includes('other')
  }

  private roots(): string[] {
    return [
      ...this.worktreeRoots(),
      this.host.userData,
      this.host.trashRoot,
      ...this.host.otherCaches(),
      ...(this.host.scratchpadRoot ? [this.host.scratchpadRoot] : []),
    ].map((root) => resolve(root))
  }

  /** What in a finished thread's scratchpad may be the only copy; one found clean is read again once it changed. */
  private async onlyCopyIn(path: string, bytes: number, lastActiveAt: number) {
    const state = `${bytes}:${lastActiveAt}`
    if (this.checked.get(path) === state) return null
    const only = await onlyCopy(path)
    if (only) this.checked.delete(path)
    else this.checked.set(path, state)
    return only
  }

  /** Inside one of Ramu's own folders and not the folder itself, after links are followed. */
  private ours(path: string): boolean {
    let real: string
    try {
      real = realpathSync(path)
    } catch {
      real = resolve(path)
    }
    return this.roots().some((root) => {
      let realRoot = root
      try {
        realRoot = realpathSync(root)
      } catch {
        // A root that does not exist yet holds nothing.
      }
      return strictlyInside(real, realRoot) || strictlyInside(resolve(path), root)
    })
  }

  start() {
    void this.finishRemovals()
    void this.checkDisk()
    this.timer = setInterval(() => void this.checkDisk(), DISK_CHECK_MS)
    this.timer.unref?.()
  }

  stop() {
    clearInterval(this.timer)
  }

  /** Deletes what a restart left of a removal, so it does not stay on the disk. */
  private finishRemovals() {
    return finishRemovals(
      this.worktreeRoots(),
      this.now(),
      ownerName(this.host.userData),
      skillExportRoot(this.host.userData),
    ).catch((error: unknown) => console.error('Finishing removed worktrees:', error))
  }

  /** Once a minute: a low disk is measured again now and then, so Needs you can say what would free it. */
  private async checkDisk() {
    const before = lowState(this.disks?.value ?? [])
    const disks = await this.readDisks()
    const now = this.now()
    const low = disks.some(({ space }) => isLowDisk(space))
    const failed = (error: unknown) => console.error('Freeing finished threads’ disk use:', error)
    if (now - this.reclaimedAt >= RECLAIM_EVERY_MS) void this.reclaim().catch(failed)
    else if (low && now - Math.max(this.lowReclaimedAt, this.reclaimedAt) >= LOW_RECLAIM_EVERY_MS)
      void this.reclaim(true).catch(failed)
    else if (low && now - this.last.measuredAt >= LOW_REMEASURE_MS) void this.measure()
    if (lowState(disks) !== before) this.host.changed?.()
  }

  private get reader() {
    return this.host.disks ?? hostDisks
  }

  /** Whether a folder is on a drive that is gone or does not answer; nothing reads it then. */
  private away(path: string) {
    return this.reader.away(path)
  }

  private there(path: string) {
    return !this.away(path) && existsSync(path)
  }

  /** The disks that hold something of Ramu's or an added repository, each once however many folders are on it. */
  private readDisks(): Promise<UsedDisk[]> {
    this.readingDisks ??= this.readDisksNow().finally(() => (this.readingDisks = null))
    return this.readingDisks
  }

  private async readDisksNow(): Promise<UsedDisk[]> {
    const { userData, worktreesRoot, scratchpadRoot, trashRoot } = this.host
    // Asked first, so that whether a drive is away is known before anything looks into its folders.
    const repositories = this.host.repositories?.() ?? []
    const [main] = await Promise.all([worktreesRoot, ...repositories].map((path) => this.reader.of(path)))
    const folders: [string, StorageUse][] = [
      [userData, 'data'],
      [trashRoot, 'data'],
      ...this.worktreeRoots().map((path): [string, StorageUse] => [path, 'worktrees']),
      ...this.host
        .threads()
        .flatMap(({ worktrees }) => worktrees.map(({ cwd }): [string, StorageUse] => [cwd, 'worktrees'])),
      ...(scratchpadRoot ? [[scratchpadRoot, 'scratchpads'] as [string, StorageUse]] : []),
      ...repositories.map((path): [string, StorageUse] => [path, 'repositories']),
    ]
    const found = new Map<string, UsedDisk>()
    const read = await Promise.all(folders.map(([path]) => this.reader.of(path)))
    folders.forEach(([, use], index) => {
      const disk = read[index]!
      const known = found.get(disk.id) ?? { ...disk, uses: [], main: disk.id === main!.id }
      if (!known.uses.includes(use)) known.uses.push(use)
      found.set(disk.id, known)
    })
    const value = [...found.values()].sort(fullestFirst)
    this.disks = { at: this.now(), value }
    return value
  }

  private async currentDisks(): Promise<UsedDisk[]> {
    return this.disks && this.now() - this.disks.at < DISK_FRESH_MS ? this.disks.value : this.readDisks()
  }

  /** Set while a disk is low, for Needs you: a nearly full one first, then the one with least left. */
  lowDisk(): LowDisk | null {
    const disks = this.disks?.value ?? []
    const [disk] = disks
      .filter(({ space }) => isLowDisk(space))
      .sort(
        (a, b) =>
          Number(isCriticalDisk(b.space)) - Number(isCriticalDisk(a.space)) || a.space!.freeBytes - b.space!.freeBytes,
      )
    if (!disk?.space) return null
    // Only what is on that disk helps it.
    const items = this.last.items.filter((item) => item.disk === disk.id)
    const safe = new Set(preselected(items))
    return {
      ...disk.space,
      safeBytes: selectedBytes(items, [...safe]),
      ...(items.some((item) => safe.has(item.id) && item.shares) ? { safeUpTo: true } : {}),
      critical: isCriticalDisk(disk.space),
      ...(disks.length > 1 && disk.name ? { name: disk.name } : {}),
    }
  }

  /** The last figures at once; a new measurement starts in the background when they are old. */
  async snapshot(): Promise<StorageSnapshot> {
    if (!this.measuring && this.now() - this.last.measuredAt >= STALE_MS) void this.measure()
    const read = await this.currentDisks()
    const { held, items, measuredAt } = this.last
    const heldOn = (id: string): Held => held.get(id) ?? { ramuBytes: 0, totals: {} }
    const disks = read.map(({ id, name, space, uses }): StorageDiskUse => ({
      id,
      ...(name ? { name } : {}),
      space,
      low: isLowDisk(space),
      critical: isCriticalDisk(space),
      uses,
      ...heldOn(id),
    }))
    const main = read.find((disk) => disk.main)
    return {
      disks,
      disk: main?.space ?? null,
      low: isLowDisk(main?.space ?? null),
      critical: isCriticalDisk(main?.space ?? null),
      ...heldOn(main?.id ?? ''),
      items,
      measuredAt,
      measuring: !!this.measuring,
      checksOnFree: true,
    }
  }

  /** Measures again now, joining one already under way. */
  measure(): Promise<void> {
    this.measuring ??= this.read()
      .then((value) => {
        this.last = value
      })
      .catch((error: unknown) => console.error('Measuring Ramu’s disk use:', error))
      .finally(() => {
        this.measuring = null
        this.host.changed?.()
      })
    return this.measuring
  }

  private async read(): Promise<Measured> {
    const items: StorageItem[] = []
    const held = new Map<string, Held>()
    // Read again first: a drive unplugged since is left alone.
    await this.readDisks()
    const add: Count = async (category, bytes, path) => {
      const { id } = await this.reader.of(path)
      const on = held.get(id) ?? { ramuBytes: 0, totals: {} }
      on.totals[category] = (on.totals[category] ?? 0) + bytes
      on.ramuBytes += bytes
      held.set(id, on)
      return id
    }
    const known = new Set<string>()
    const leftovers = new Map<string, string>()

    for (const thread of this.host.threads()) {
      const cwds = thread.worktrees.map((tree) => tree.cwd).filter((cwd) => this.there(cwd))
      if (!cwds.length) continue
      for (const cwd of cwds) known.add(resolve(cwd))
      const measured = await this.measureWorktrees(cwds)
      const works = await Promise.all(cwds.map(workOf))
      const allLanded = (await Promise.all(cwds.map((cwd) => landed(cwd).catch(() => false)))).every(Boolean)
      const state: StorageThreadState = thread.archived
        ? 'archived'
        : thread.pullRequestOpen
          ? 'active'
          : thread.done
            ? 'done'
            : allLanded
              ? 'landed'
              : 'active'
      const path = commonFolder(cwds)
      const foreign = await this.foreign(cwds)
      const base = {
        taskId: thread.taskId,
        projectId: thread.projectId,
        projectName: thread.projectName,
        thread: state,
        ...(thread.busy ? { busy: true } : {}),
        ...(thread.pinned || thread.kept ? { held: true } : {}),
      }
      const own = measured.total - measured.caches.reduce((sum, cache) => sum + cache.bytes, 0)
      const disk = await add('worktree', own, path)
      items.push({
        ...base,
        disk,
        ...(measured.caches.some((cache) => cache.shares) ? { shares: true } : {}),
        id: `worktree:${thread.taskId}`,
        category: 'worktree',
        label: thread.title,
        path,
        bytes: measured.total,
        work: worst(works),
        removable: state !== 'active' && !thread.shared && !thread.busy && !foreign,
        undo: worst(works) === 'saved' ? 'on-remote' : 'kept-in-git',
      })
      for (const cache of measured.caches) {
        items.push({
          ...base,
          disk,
          ...(cache.shares ? { shares: true } : {}),
          id: `cache:${cache.path}`,
          category: 'build-cache',
          label: `${thread.title} · ${relative(path, cache.path)}`,
          path: cache.path,
          bytes: cache.bytes,
          removable: !foreign,
          undo: 'rebuilt',
        })
        await add('build-cache', cache.bytes, cache.path)
      }
    }

    const checkouts: { cwd: string; root: string }[] = []
    for (const root of this.worktreeRoots())
      if (!this.away(root)) for (const cwd of await worktreeFolders(root)) checkouts.push({ cwd, root })
    const loose = checkouts.filter(({ cwd }) => !known.has(resolve(cwd)))
    items.push(...(await this.looseWorktrees(loose, leftovers, add)))
    this.leftovers = leftovers
    const left = await this.leftoverFolders(checkouts.map(({ cwd }) => cwd))
    for (const item of left) items.push({ ...item, disk: await add('worktree', item.bytes, item.path) })
    items.push(
      ...(await this.otherFiles(
        [
          ...known,
          ...[...checkouts.map(({ cwd }) => cwd), ...left.map(({ path }) => path)].map((path) => resolve(path)),
        ],
        add,
      )),
    )

    for (const item of await this.unlinked()) items.push({ ...item, disk: await add('trash', item.bytes, item.path) })

    const data = this.host.userData
    const names = await readdir(data).catch(() => [] as string[])
    for (const name of names.filter((entry) => LOG.test(entry))) {
      const path = join(data, name)
      const bytes = (await lstat(path).catch(() => null))?.size ?? 0
      const disk = await add('logs', bytes, path)
      if (ROTATED_LOG.test(name))
        items.push({
          disk,
          id: `log:${name}`,
          category: 'logs',
          label: name,
          path,
          bytes,
          modifiedAt: (await lstat(path).catch(() => null))?.mtimeMs,
          removable: true,
          undo: 'none',
        })
    }

    // Recordings and screenshots are attachments of a message and stay with it, unless the person chose an age after
    // which those of finished threads go.
    const old = await this.oldMedia()
    const attachmentRoot = join(data, 'attachments')
    const media: Record<'recordings' | 'screenshots' | 'attachments', number> = {
      recordings: 0,
      screenshots: 0,
      attachments: 0,
    }
    for (const id of await readdir(attachmentRoot).catch(() => [] as string[])) {
      for (const file of await readdir(join(attachmentRoot, id)).catch(() => [] as string[])) {
        if (file === 'metadata.json') continue
        const bytes = (await lstat(join(attachmentRoot, id, file)).catch(() => null))?.size ?? 0
        const ext = extname(file).toLowerCase()
        media[VIDEO.has(ext) ? 'recordings' : PICTURE.has(ext) ? 'screenshots' : 'attachments'] += bytes
      }
    }
    for (const [category, total] of Object.entries(media) as [keyof typeof media, number][]) {
      if (!total) continue
      const disk = await add(category, total, attachmentRoot)
      const aged = category === 'attachments' ? [] : old.filter((entry) => entry.category === category)
      const agedBytes = aged.reduce((sum, entry) => sum + entry.bytes, 0)
      if (agedBytes)
        items.push({
          disk,
          id: `old:${category}`,
          category,
          label: category === 'recordings' ? 'Old recordings' : 'Old screenshots and pictures',
          path: attachmentRoot,
          bytes: agedBytes,
          removable: true,
          undo: 'none',
        })
      const bytes = total - agedBytes
      if (!bytes) continue
      items.push({
        disk,
        id: `kept:${category}`,
        category,
        label: STORAGE_CATEGORY_LABEL[category],
        path: attachmentRoot,
        bytes,
        removable: false,
        undo: 'none',
      })
    }

    const updates = join(data, 'app-updates')
    const staged = await this.stagedUpdate()
    for (const name of await readdir(updates).catch(() => [] as string[])) {
      if (name === 'ready.json' || name === staged) continue
      const path = join(updates, name)
      const info = await lstat(path).catch(() => null)
      if (this.downloading(name, info?.mtimeMs)) continue
      const bytes = info?.size ?? 0
      items.push({
        disk: await add('updates', bytes, path),
        id: `update:${name}`,
        category: 'updates',
        label: name,
        path,
        bytes,
        modifiedAt: info?.mtimeMs,
        removable: true,
        undo: 'downloaded',
      })
    }

    for (const runtime of await this.oldRuntimes()) {
      items.push({
        disk: await add('updates', runtime.bytes, runtime.path),
        id: `runtime:${basename(runtime.path)}`,
        category: 'updates',
        label: `Background runtime ${basename(runtime.path).slice(0, 8)}`,
        ...runtime,
        removable: true,
        undo: 'none',
      })
    }

    const others = [...APP_CACHES.map((name) => join(data, name)), ...this.host.otherCaches()].filter((path) =>
      this.there(path),
    )
    const trash = this.there(this.host.trashRoot) ? [this.host.trashRoot] : []
    const measured = await this.measureSizes([...trash, ...others])
    for (const path of trash) {
      const bytes = measured.get(path) ?? 0
      const disk = await add('trash', bytes, path)
      if (bytes)
        items.push({
          disk,
          id: 'trash',
          category: 'trash',
          label: STORAGE_CATEGORY_LABEL.trash,
          path,
          bytes,
          removable: true,
          undo: 'none',
        })
    }
    for (const path of others) {
      const bytes = measured.get(path) ?? 0
      const disk = await add('caches', bytes, path)
      if (bytes)
        items.push({
          disk,
          id: `other:${basename(path)}`,
          category: 'caches',
          label: basename(path),
          path,
          bytes,
          removable: false,
          undo: 'none',
        })
    }

    await this.readScratchpads(items, held, add)

    items.sort((a, b) => b.bytes - a.bytes)
    return { held, items, measuredAt: this.now() }
  }

  /**
   * Worktrees that belong to no thread Ramu made them for: an agent's own `git worktree add`, a deleted thread's, or one
   * a crash left. One whose maker can be told goes with that thread once it is finished. The others stay until the
   * person picks them, and only while nothing uses them; one Ramu has no record of also only while its work is saved.
   */
  private async looseWorktrees(
    found: readonly { cwd: string; root: string }[],
    repositories: Map<string, string>,
    add: Count,
  ): Promise<StorageItem[]> {
    if (!found.length) return []
    const items: StorageItem[] = []
    const folders = await Promise.all(
      found.map(async ({ cwd }) => ({
        path: cwd,
        madeAt: Math.round((await lstat(join(cwd, '.git')).catch(() => null))?.birthtimeMs ?? 0),
      })),
    )
    const makers = (await this.host.worktreeMakers?.(folders)) ?? new Map<string, string>()
    const threads = this.host.scratchpadThreads?.() ?? new Map<string, StorageScratchpadThread>()
    const uses = await this.usesOf(found.map(({ cwd }) => cwd))
    for (const { cwd, root } of found) {
      const claim = await this.host.worktreeClaim(cwd)
      const measured = await this.measureWorktrees([cwd])
      const work = await workOf(cwd)
      const repo = await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']).catch(() => '')
      if (repo.trim()) repositories.set(resolve(cwd), dirname(repo.trim()))
      const merged = await landed(cwd).catch(() => false)
      const branch = await git(cwd, ['branch', '--show-current'])
        .then(async (name) => name.trim() || (await git(cwd, ['rev-parse', '--short', 'HEAD'])).trim())
        .catch(() => '')
      const maker = makers.get(cwd)
      const thread = maker ? threads.get(maker) : undefined
      const used = uses.get(cwd)
      const blocked: Reason | undefined = !repo.trim()
        ? { text: 'Its repository is gone' }
        : claim === 'other'
          ? OTHER_COPY
          : used === UNSURE && claim === 'mine'
            ? undefined
            : used
      const base = {
        disk: await add('worktree', measured.total - measured.caches.reduce((sum, cache) => sum + cache.bytes, 0), cwd),
        ...(blocked ? { blocked } : {}),
        ...(maker && thread
          ? {
              taskId: maker,
              projectId: thread.projectId,
              projectName: thread.projectName,
              thread: thread.state,
              ...(thread.busy ? { busy: true } : {}),
              ...(thread.held ? { held: true } : {}),
            }
          : { thread: 'none' as const }),
      }
      const label = thread ? thread.title : relative(root, cwd)
      items.push({
        ...base,
        id: `worktree:${cwd}`,
        category: 'worktree',
        label,
        path: cwd,
        bytes: measured.total,
        work,
        ...(branch ? { branch } : {}),
        ...(merged ? { merged } : {}),
        ...(measured.caches.some((cache) => cache.shares) ? { shares: true } : {}),
        // Work in one Ramu made is kept in Git first; in one it has no record of, nothing is touched while it is unsaved.
        removable:
          !blocked &&
          !thread?.busy &&
          thread?.state !== 'active' &&
          (work === 'saved' || (claim === 'mine' && !thread)),
        undo: work === 'saved' ? 'on-remote' : 'kept-in-git',
      })
      for (const cache of measured.caches) {
        await add('build-cache', cache.bytes, cache.path)
        items.push({
          ...base,
          id: `cache:${cache.path}`,
          category: 'build-cache',
          label: `${label} · ${relative(cwd, cache.path)}`,
          path: cache.path,
          bytes: cache.bytes,
          ...(cache.shares ? { shares: true } : {}),
          removable: claim === 'mine' && !blocked,
          undo: 'rebuilt',
        })
      }
    }
    return items
  }

  /** Why each folder that something uses now stays, by folder. */
  private async usesOf(paths: readonly string[]): Promise<Map<string, Reason>> {
    const running = await (this.host.foldersInUse ?? foldersInUse)(paths)
    const threads = (await this.host.worktreeUses?.(paths)) ?? new Map<string, string>()
    const uses = new Map<string, Reason>()
    for (const path of paths) {
      const thread = threads.get(path)
      if (thread) uses.set(path, { text: 'Used by {0}', values: { 0: thread } })
      else if (!running) uses.set(path, UNSURE)
      else if (running.has(path)) uses.set(path, { text: 'A running program uses it' })
    }
    return uses
  }

  /**
   * What else is in the worktrees folders, one row a folder, so that the figures add up: a checkout still being set up,
   * files an agent put beside its worktree lately, one still being removed.
   */
  private async otherFiles(counted: readonly string[], add: Count): Promise<StorageItem[]> {
    const items: StorageItem[] = []
    for (const root of this.worktreeRoots()) {
      if (this.away(root)) continue
      const rest: string[] = []
      const walk = async (dir: string): Promise<void> => {
        for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
          const path = join(dir, entry.name)
          if (counted.includes(resolve(path))) continue
          if (entry.isDirectory() && counted.some((one) => strictlyInside(one, resolve(path)))) await walk(path)
          else rest.push(path)
        }
      }
      await walk(root)
      const measured = await this.measureSizes(rest)
      const bytes = [...measured.values()].reduce((sum, size) => sum + size, 0)
      if (!bytes) continue
      items.push({
        disk: await add('worktree', bytes, root),
        id: `beside:${root}`,
        category: 'caches',
        label: 'Files beside the worktrees',
        path: root,
        bytes,
        removable: false,
        undo: 'none',
      })
    }
    return items
  }

  /**
   * Each thread's scratchpad, counted with Ramu's other caches; one with a thread that is open stays, and one whose
   * thread this copy deleted can always go. One Ramu cannot tell is its own stays.
   */
  private async readScratchpads(items: StorageItem[], held: Map<string, Held>, add: Count): Promise<void> {
    const root = this.host.scratchpadRoot
    if (!root || this.away(root)) return
    const names = (await readdir(root, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
    if (!names.length) return
    const threads = this.host.scratchpadThreads?.() ?? new Map<string, StorageScratchpadThread>()
    const measured = await this.measureSizes(names.map((name) => join(root, name)))
    const uses = (await this.host.scratchpadUses?.()) ?? new Map<string, string>()
    const { worktreeDays } = this.host.limits()
    for (const name of names) {
      const path = join(root, name)
      const bytes = measured.get(path) ?? 0
      const thread = threads.get(name)
      const claim = this.host.scratchpadClaim(name)
      const owned = claim === 'mine' || (claim === 'unknown' && !!thread)
      // An empty folder of an open thread is just where its agent was told to write.
      if (!bytes && (thread || !owned)) continue
      const disk = await add('caches', bytes, path)
      const on = held.get(disk)!
      on.scratchpadBytes = (on.scratchpadBytes ?? 0) + bytes
      const removable = owned && (!thread || (thread.state !== 'active' && !thread.busy))
      const only = removable ? await this.onlyCopyIn(path, bytes, thread?.lastActiveAt ?? 0) : null
      const usedBy = removable ? uses.get(name) : undefined
      const waiting = !!thread && this.now() - thread.lastActiveAt < SCRATCHPAD_KEEP_MS
      // A done thread's goes with its worktree, so never when those are kept.
      const goes = thread?.state === 'archived' || (thread?.state === 'done' && worktreeDays > 0)
      const goesAt =
        thread && goes
          ? thread.lastActiveAt + Math.max(SCRATCHPAD_KEEP_MS, thread.state === 'done' ? worktreeDays * 86_400_000 : 0)
          : 0
      items.push({
        disk,
        id: `scratchpad:${name}`,
        category: 'caches',
        label: thread?.title ?? (owned ? 'Scratchpad of a deleted thread' : 'Scratchpad Ramu cannot tell is its own'),
        path,
        bytes,
        ...(thread
          ? {
              taskId: name,
              projectId: thread.projectId,
              projectName: thread.projectName,
              thread: thread.state,
              ...(thread.busy ? { busy: true } : {}),
              ...(thread.held ? { kept: true } : {}),
              // For a week after the thread finished, what an agent left there for the person is not checked for them.
              ...(thread.held || waiting || only || usedBy ? { held: true } : {}),
              ...(removable && !thread.held && !only && !usedBy && goesAt > this.now() ? { goesAt } : {}),
            }
          : { thread: 'none' as const, ...(only || usedBy ? { held: true } : {}) }),
        ...(only ? { only } : {}),
        ...(usedBy ? { usedBy } : {}),
        removable,
        undo: 'none',
      })
    }
  }

  /** Folders in the Ramu folder no project is linked to; the person's own look the same, so only empty ones are safe. */
  private async unlinked(): Promise<StorageItem[]> {
    const found = (await this.host.unlinkedFolders?.()) ?? []
    const measured = await this.measureSizes(found.filter(({ empty }) => !empty).map(({ path }) => path))
    return found.map(({ path, name, empty }) => ({
      id: `${UNLINKED}${path}`,
      category: 'trash' as const,
      label: name,
      path,
      bytes: measured.get(path) ?? 0,
      thread: 'none' as const,
      ...(empty ? { empty } : {}),
      removable: true,
      undo: 'none' as const,
    }))
  }

  /**
   * Threads' folders with files in them but no worktree: a clone, pictures or notes an agent left beside its checkout.
   * Nothing removes one by itself; Free up space shows what it holds and the person decides.
   */
  private async leftoverFolders(checkouts: readonly string[]): Promise<StorageItem[]> {
    const found: { path: string; label: string; holds: string[] }[] = []
    for (const root of this.worktreeRoots().filter((path) => !this.away(path)))
      for (const project of await subfolders(root))
        for (const path of await subfolders(project)) {
          if (checkouts.some((cwd) => cwd === path || strictlyInside(cwd, path))) continue
          const holds = await this.leftIn(path)
          if (holds?.length) found.push({ path, label: relative(root, path), holds })
        }
    const measured = await this.measureSizes(found.map(({ path }) => path))
    return Promise.all(
      found.map(async ({ path, label, holds }) => {
        const bytes = measured.get(path) ?? 0
        const [first, second, ...more] = holds
        const name = [first, second].filter(Boolean).join(', ') + (more.length ? ` +${more.length}` : '')
        return {
          id: `${LEFTOVER}${path}`,
          // Apps from before leftovers show the trash as what cannot be undone, which this is too.
          category: 'trash' as const,
          label,
          path,
          bytes,
          thread: 'none' as const,
          only: (await this.onlyCopyIn(path, bytes, 0)) ?? { why: 'files' as const, name },
          removable: true,
          undo: 'none' as const,
        }
      }),
    )
  }

  /**
   * What a thread's folder still holds, or null when it is not left over: a thread not finished uses it, or something in
   * it changed in the last week, as another copy of Ramu at work there would.
   */
  private async leftIn(path: string): Promise<string[] | null> {
    const used = this.host
      .threads()
      .some(
        (thread) =>
          (thread.busy || (!thread.archived && !thread.done)) &&
          thread.worktrees.some(({ cwd }) => resolve(cwd) === path || strictlyInside(resolve(cwd), path)),
      )
    if (used) return null
    const names = (await ownEntries(path, skillExportRoot(this.host.userData)))?.filter((name) => name !== '.DS_Store')
    if (!names) return null
    for (const entry of [path, ...names.map((name) => join(path, name))]) {
      const info = await lstat(entry).catch(() => null)
      if (!info || this.now() - info.mtimeMs < LEFTOVER_AFTER_MS) return null
    }
    return names
  }

  /** The downloaded update Ramu installs next, by file name. */
  private stagedUpdate(): Promise<string | null> {
    return readFile(join(this.host.userData, 'app-updates', 'ready.json'), 'utf8')
      .then((text) => (JSON.parse(text) as { release?: { assetName?: string } }).release?.assetName ?? null)
      .catch(() => null)
  }

  private downloading(name: string, modifiedAt: number | undefined): boolean {
    return name.endsWith('.partial') && modifiedAt !== undefined && this.now() - modifiedAt < PARTIAL_FRESH_MS
  }

  /** Screenshots and recordings older than the chosen age that no unfinished or held thread shows. */
  private async oldMedia() {
    const days = this.host.limits().mediaDays
    if (!days) return []
    const inUse = await this.host.attachmentsInUse()
    const root = join(this.host.userData, 'attachments')
    const found: { path: string; category: 'recordings' | 'screenshots'; bytes: number }[] = []
    for (const id of await readdir(root).catch(() => [] as string[])) {
      if (inUse.has(id)) continue
      for (const file of await readdir(join(root, id)).catch(() => [] as string[])) {
        const ext = extname(file).toLowerCase()
        const category = VIDEO.has(ext) ? 'recordings' : PICTURE.has(ext) ? 'screenshots' : null
        if (!category) continue
        const info = await lstat(join(root, id, file)).catch(() => null)
        if (info && this.now() - info.mtimeMs >= days * 86_400_000)
          found.push({ path: join(root, id), category, bytes: info.size })
      }
    }
    return found
  }

  /** Copies of earlier builds the service ran from. The newest and the one running now stay. */
  private async oldRuntimes() {
    const root = join(this.host.userData, 'background-runtimes')
    const folders = await Promise.all(
      (await readdir(root).catch(() => [] as string[])).map(async (name) => {
        const path = join(root, name)
        return { path, modifiedAt: (await lstat(path).catch(() => null))?.mtimeMs ?? 0 }
      }),
    )
    const running = [process.execPath, process.argv[1] ?? '']
    const old = folders
      .sort((a, b) => b.modifiedAt - a.modifiedAt)
      .slice(1)
      .filter((folder) => !running.some((file) => strictlyInside(file, folder.path)))
    const measured = await this.measureSizes(old.map((folder) => folder.path))
    return old.map((folder) => ({ ...folder, bytes: measured.get(folder.path) ?? 0 }))
  }

  /** A thread's worktrees in all, and the build caches Git ignores inside them. */
  private async measureWorktrees(cwds: string[]) {
    const caches: string[] = []
    for (const cwd of cwds) {
      const listing = await git(cwd, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], {
        timeoutMs: 60_000,
      }).catch(() => '')
      for (const dir of buildCacheDirs(listing)) caches.push(join(cwd, dir))
    }
    // Separate runs: GNU du counts a folder once per run, so a cache measured with its worktree would read as empty.
    const trees = await this.measureSizes(cwds)
    const inside = await this.measureSizes(caches)
    return {
      total: cwds.reduce((sum, cwd) => sum + (trees.get(cwd) ?? 0), 0),
      caches: caches
        .map((path) => ({ path, bytes: inside.get(path) ?? 0, shares: sharesFiles(path) }))
        .filter((cache) => cache.bytes > 0),
    }
  }

  /** The item as last measured, or null when it is gone. */
  item(id: string): StorageItem | null {
    return this.last.items.find((item) => item.id === id) ?? null
  }

  items(): StorageItem[] {
    return this.last.items
  }

  /**
   * Removes the chosen items. One holding unsaved work is removed only when `confirmed` names it, after its changes
   * are kept in Git; each is checked again first, since the figures may be minutes old. One `asSafe` names was offered
   * to the person as safe, so it also stays when it no longer is: its thread was pinned or kept, or works now.
   */
  async free(
    ids: readonly string[],
    confirmed: readonly string[] = [],
    asSafe: readonly string[] = [],
  ): Promise<StorageFreeResult> {
    const result: StorageFreeResult = { freedBytes: 0, removed: [], skipped: [] }
    // A measurement finishing meanwhile replaces `last`, and no longer lists what this one removed.
    const measured = this.last.items
    let threads = new Map<string, StorageThread>()
    let readAt = -Infinity
    const unlinked: StorageItem[] = []
    const done = (item: StorageItem, kept?: string | null) =>
      result.removed.push({
        id: item.id,
        label: item.label,
        bytes: item.bytes,
        undo: item.undo,
        ...(kept ? { keptAt: kept } : {}),
      })
    for (const id of new Set(ids)) {
      const item = measured.find((entry) => entry.id === id)
      if (Date.now() - readAt >= THREADS_FRESH_MS) {
        threads = new Map(this.host.threads().map((thread) => [thread.taskId, thread]))
        readAt = Date.now()
      }
      if (!item) {
        result.skipped.push({ id, label: id, reason: 'It is no longer there; measure again.' })
        continue
      }
      const skip = (reason: string) => result.skipped.push({ id, label: item.label, reason })
      if (!item.removable) {
        skip('Ramu does not remove this from here.')
        continue
      }
      if (isUnlinkedItem(item)) {
        unlinked.push(item)
        continue
      }
      // The trash is emptied by its own owner, never by path.
      if ((item.category !== 'trash' || isLeftoverItem(item)) && !this.ours(item.path)) {
        skip('It is outside Ramu’s own folders.')
        continue
      }
      try {
        const changed = asSafe.includes(id) ? this.noLongerSafe(item, threads) : null
        if (changed) {
          skip(changed)
          continue
        }
        const kept = await this.remove(item, threads, confirmed.includes(id))
        if (typeof kept === 'string' && kept.startsWith('skip:')) {
          skip(kept.slice(5))
          continue
        }
        done(item, kept)
      } catch (error) {
        skip(error instanceof Error ? error.message : String(error))
      }
    }
    // Together, so the folders with nothing in them are one step in the trash.
    if (unlinked.length && this.host.trashUnlinked) {
      const stayed = await this.host.trashUnlinked(
        unlinked.map((item) => ({ path: item.path, name: item.label, empty: !!item.empty })),
      )
      for (const item of unlinked) {
        const reason = stayed.get(item.path)
        if (reason) result.skipped.push({ id: item.id, label: item.label, reason })
        else done(item)
      }
      result.trashed = unlinked.length - stayed.size
    }
    // A cache inside a removed worktree went with it.
    result.freedBytes = freedBytes(
      measured,
      result.removed.map((entry) => entry.id),
    )
    const removed = new Set(result.removed.map((entry) => entry.id))
    if (measured.some((item) => removed.has(item.id) && item.shares)) result.upTo = true
    this.last = { ...this.last, items: this.last.items.filter((item) => !removed.has(item.id)) }
    this.disks = null
    // One already under way may have read what is now gone, so measure once more after it.
    if (this.measuring) void this.measuring.then(() => this.measure())
    else void this.measure()
    return result
  }

  /** Why an item offered as safe is not now, from what its thread is like at this moment. */
  private noLongerSafe(item: StorageItem, threads: Map<string, StorageThread>): string | null {
    if (!isSafeToFree(item)) return 'It is no longer safe to remove without asking.'
    if (!item.taskId) return null
    const thread = threads.get(item.taskId)
    const scratchpad = isScratchpadItem(item) ? this.host.scratchpadThreads?.().get(item.taskId) : undefined
    if (thread?.busy || scratchpad?.busy) return 'Its thread is working now.'
    if (thread?.pinned || thread?.kept || scratchpad?.held) return 'Its thread is pinned or kept.'
    return null
  }

  /** Removes one item; returns where unsaved changes were kept, or `skip:` and why it was left. */
  private async remove(
    item: StorageItem,
    threads: Map<string, StorageThread>,
    confirmed: boolean,
  ): Promise<string | null> {
    if (isLeftoverItem(item)) {
      if (!confirmed) return 'skip:It holds files; confirm to remove it.'
      // Read again: a thread may have started there, or a file may have changed, since the measurement.
      if ((await worktreeFolders(item.path)).length || !(await this.leftIn(item.path))?.length)
        return 'skip:Something uses it again; measure again.'
      await deleteTree(item.path)
      return null
    }
    // The trash and old media are found again by their owners; everything else by its path.
    const byPath = !['trash', 'screenshots', 'recordings'].includes(item.category)
    if (this.away(item.path)) return 'skip:Its disk is not connected.'
    if (byPath && !existsSync(item.path)) return 'skip:It is no longer there; measure again.'
    switch (item.category) {
      case 'worktree': {
        if (item.id === `worktree:${item.path}`) return this.removeLoose(item, confirmed)
        const thread = item.taskId ? threads.get(item.taskId) : undefined
        if (!thread) return 'skip:Its thread is gone; measure again.'
        if (thread.busy) return 'skip:Its thread is working now.'
        if (thread.pullRequestOpen && !thread.archived) return 'skip:Its pull request is still open.'
        const cwds = thread.worktrees.map((tree) => tree.cwd).filter((cwd) => existsSync(cwd))
        // Landed is read again: the thread may have committed since the measurement.
        if (!thread.archived && !thread.done) {
          const onDefault = item.thread === 'landed' && (await Promise.all(cwds.map(landed))).every(Boolean)
          if (!onDefault) return 'skip:Its thread is still open.'
        }
        if (await this.foreign(cwds)) return 'skip:Another copy of Ramu may be using it.'
        const work = worst(await Promise.all(cwds.map(workOf)))
        if (work !== 'saved' && !confirmed) return 'skip:It has work that is not pushed; confirm to remove it.'
        if (work === 'unknown') return 'skip:Git cannot read it, so Ramu leaves it.'
        const kept: string[] = []
        if (work !== 'saved') for (const cwd of cwds) kept.push(await keepInGit(cwd, thread.taskId))
        if (!(await this.host.releaseWorktrees(thread.taskId, work !== 'saved')))
          return 'skip:Another thread shares this worktree, or Git refused.'
        return kept.length ? kept.join(', ') : null
      }
      case 'build-cache': {
        // Only what Git still ignores, so a folder that became part of the project is never removed.
        const repo = await git(dirname(item.path), ['rev-parse', '--show-toplevel']).catch(() => '')
        const top = repo.trim()
        const real = realpathSync(item.path)
        if (!top || !strictlyInside(real, realpathSync(top))) return 'skip:It is not inside a worktree any more.'
        const path = relative(realpathSync(top), real).split(sep).join('/')
        const ignored = await git(top, ['check-ignore', '-q', '--', path]).then(
          () => true,
          () => false,
        )
        if (!ignored) return 'skip:Git no longer ignores it.'
        const claim = await this.host.worktreeClaim(top)
        if (claim === 'other' || (item.thread === 'none' && claim !== 'mine'))
          return 'skip:Another copy of Ramu may be using it.'
        await rm(item.path, { recursive: true, force: true })
        return null
      }
      case 'updates': {
        const name = basename(item.path)
        if (item.id.startsWith('update:')) {
          if (name === (await this.stagedUpdate())) return 'skip:Ramu installs this update next.'
          if (this.downloading(name, (await lstat(item.path)).mtimeMs)) return 'skip:It is still downloading.'
        }
        await rm(item.path, { recursive: true, force: true })
        return null
      }
      case 'logs':
        await rm(item.path, { recursive: true, force: true })
        return null
      case 'caches': {
        if (!isScratchpadItem(item)) return 'skip:Ramu does not remove this from here.'
        const taskId = item.id.slice('scratchpad:'.length)
        // Read again: the thread may have started working, or a command from the scratchpad, since the measurement.
        const thread = this.host.scratchpadThreads?.().get(taskId)
        if (thread?.busy) return 'skip:Its thread is working now.'
        if (thread?.state === 'active') return 'skip:Its thread is still open.'
        if (thread && this.now() - thread.lastActiveAt < SCRATCHPAD_KEEP_MS && !confirmed)
          return 'skip:Its thread finished less than a week ago; confirm to remove its scratchpad.'
        const claim = this.host.scratchpadClaim(taskId)
        if (claim === 'other' || (!thread && claim !== 'mine')) return 'skip:Another copy of Ramu may be using it.'
        if (this.host.scratchpadInUse?.(taskId)) return 'skip:A command still runs from it.'
        if (!confirmed && (await onlyCopy(item.path)))
          return 'skip:It may hold the only copy of something; confirm to remove it.'
        if (!this.host.removeScratchpad) return 'skip:Ramu does not remove this from here.'
        await this.host.removeScratchpad(taskId)
        return null
      }
      case 'screenshots':
      case 'recordings': {
        // Read again: a message since the measurement may show one of them now.
        const aged = (await this.oldMedia()).filter((entry) => entry.category === item.category)
        if (!aged.length) return 'skip:It is no longer there; measure again.'
        for (const entry of aged) await rm(entry.path, { recursive: true, force: true })
        return null
      }
      case 'trash':
        await this.host.emptyTrash()
        return null
      default:
        return 'skip:Ramu does not remove this from here.'
    }
  }

  /** Removes a worktree no thread was given, after looking again at whose it is, its work and what uses it. */
  private async removeLoose(item: StorageItem, confirmed: boolean): Promise<string | null> {
    const claim = await this.host.worktreeClaim(item.path)
    if (claim === 'other') return 'skip:Another copy of Ramu may be using it.'
    const thread = item.taskId ? this.host.scratchpadThreads?.().get(item.taskId) : undefined
    if (item.taskId && !thread) return 'skip:Its thread is gone; measure again.'
    if (thread?.busy) return 'skip:Its thread is working now.'
    if (thread?.state === 'active') return 'skip:Its thread is still open.'
    const used = (await this.usesOf([item.path])).get(item.path)
    if (used && !(used === UNSURE && claim === 'mine'))
      return `skip:${used.values ? 'An open thread uses it.' : `${used.text}.`}`
    const work = await workOf(item.path)
    if (work === 'unknown') return 'skip:Git cannot read it, so Ramu leaves it.'
    if (work !== 'saved' && (claim !== 'mine' || thread))
      return 'skip:It has work that is not pushed, so Ramu leaves it.'
    // Nobody finished a thread for this one, so only the person's own choice removes it.
    if (!confirmed && (!thread || work !== 'saved')) return 'skip:It belongs to no thread; confirm to remove it.'
    const repo = this.leftovers.get(resolve(item.path))
    if (!repo) return 'skip:Git does not know this worktree.'
    const kept = work === 'saved' ? null : await keepInGit(item.path, basename(item.path))
    await removeWorktree(repo, item.path, {
      roots: this.worktreeRoots(),
      discardChanges: work !== 'saved',
      owner: ownerName(this.host.userData),
      skillExports: skillExportRoot(this.host.userData),
    })
    return kept
  }

  /**
   * Frees by itself what `reclaimable` allows, from a fresh measurement and after the person's waits. Work not committed
   * and pushed is never removed here; it stays for the person's Free up space, which asks. With `lowOnly`, only from
   * disks that are low: freeing another one would not help them. A reclaim already under way is joined.
   */
  reclaim(lowOnly = false): Promise<StorageFreeResult | null> {
    this.reclaiming ??= this.reclaimNow(lowOnly).finally(() => (this.reclaiming = null))
    return this.reclaiming
  }

  private async reclaimNow(lowOnly: boolean): Promise<StorageFreeResult | null> {
    this.lowReclaimedAt = this.now()
    if (!lowOnly) this.reclaimedAt = this.now()
    await this.finishRemovals()
    await this.measure()
    // Read after measuring: a thread that started working meanwhile keeps its folders.
    const threads = new Map(
      this.host
        .threads()
        .filter((thread) => !thread.busy)
        .map((thread) => [thread.taskId, { lastActiveAt: thread.lastActiveAt, held: thread.pinned || thread.kept }]),
    )
    // Threads with a scratchpad but no worktree of their own, such as chats and threads in the project's checkout.
    for (const [taskId, thread] of this.host.scratchpadThreads?.() ?? [])
      if (!thread.busy && !threads.has(taskId))
        threads.set(taskId, { lastActiveAt: thread.lastActiveAt, held: thread.held })
    const low = new Set((await this.readDisks()).filter(({ space }) => isLowDisk(space)).map(({ id }) => id))
    const onLow = (item: StorageItem) => !!item.disk && low.has(item.disk)
    const ids = reclaimable(
      lowOnly ? this.last.items.filter(onLow) : this.last.items,
      threads,
      onLow,
      this.now(),
      this.host.limits(),
    )
    if (!ids.length) return null
    const result = await this.free(ids)
    if (result.removed.length)
      console.warn(
        `Storage: freed ${Math.round(result.freedBytes / 1024 ** 2)} MB from finished threads (${result.removed.map((entry) => entry.label).join(', ')}).`,
      )
    return result
  }

  /** Waits for the measurement under way, for tests and the agent tool asking for fresh figures. */
  settled(): Promise<void> {
    return this.measuring ?? Promise.resolve()
  }
}

/**
 * Keeps a worktree's uncommitted changes and unpushed commits under `refs/ramu/kept/…` in its repository, so removing
 * the folder loses nothing: the ref outlives the worktree and its branch, and any thread can check it out.
 */
export async function keepInGit(cwd: string, name: string): Promise<string> {
  const snapshot = await snapshotTree(cwd)
  const commit = await checkpointCommit(cwd, snapshot, name)
  const ref = `refs/ramu/kept/${name.replace(/[^\w.-]/g, '-')}-${Date.now()}`
  await git(cwd, ['update-ref', ref, commit])
  return ref
}
