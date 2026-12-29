import { memorySize } from './resources'

/** What a piece of Ramu's disk use is, for the breakdown and for what removing it means. */
export type StorageCategory =
  'worktree' | 'build-cache' | 'logs' | 'recordings' | 'screenshots' | 'attachments' | 'trash' | 'updates' | 'caches'

/** Breakdown order, largest kinds of use first as they usually are. */
export const STORAGE_CATEGORIES: readonly StorageCategory[] = [
  'worktree',
  'build-cache',
  'recordings',
  'screenshots',
  'attachments',
  'logs',
  'trash',
  'updates',
  'caches',
]

/** Copy to translate where it is shown. */
export const STORAGE_CATEGORY_LABEL: Record<StorageCategory, string> = {
  worktree: 'Worktrees',
  'build-cache': 'Build caches and node_modules',
  logs: 'Logs',
  recordings: 'Recordings',
  screenshots: 'Screenshots and pictures',
  attachments: 'Other attachments',
  trash: 'Ramu’s trash',
  updates: 'Old app updates',
  caches: 'Other Ramu caches',
}

/**
 * Where a worktree's thread stands: archived, done, or its commits already on the default branch (landed); `active`
 * otherwise. `none` is a folder in Ramu's worktrees that belongs to no thread.
 */
export type StorageThreadState = 'archived' | 'done' | 'landed' | 'active' | 'none'

/**
 * Whether removing it would lose work: `saved` means every change is committed and on a remote or the default branch.
 * `unknown` is a folder Git could not read, which counts as unsaved.
 */
export type StorageWork = 'saved' | 'uncommitted' | 'unpushed' | 'unknown'

/** What undoing a removal can do: nothing (it comes back by itself or is gone), or the changes kept in Git. */
export type StorageUndo = 'rebuilt' | 'downloaded' | 'on-remote' | 'kept-in-git' | 'none'

export interface StorageItem {
  /** Stable across measurements, so a selection survives a refresh. */
  id: string
  category: StorageCategory
  /** A file or folder name, a thread title or a short description; shown as is. */
  label: string
  /** Where it is, for the person to recognise it; never taken back from a caller. */
  path: string
  bytes: number
  taskId?: string
  projectId?: string
  projectName?: string
  thread?: StorageThreadState
  work?: StorageWork
  /** The thread is working now: its caches and worktree are in use. */
  busy?: boolean
  /** Its thread is pinned or kept: never removed by itself or checked for the person. */
  held?: boolean
  /** Its thread is pinned or kept, for a scratchpad, which is also held for its first week. */
  kept?: boolean
  /**
   * A scratchpad that may be the only copy of something: a repository whose work is nowhere else, a key file, or more
   * files than Ramu checks. It is held, so nothing removes it without the person. `files` is a folder a thread left
   * behind, by what it holds.
   */
  only?: { why: 'repository' | 'key' | 'unchecked' | 'files'; name: string }
  /** The title of an open thread that uses this finished thread's scratchpad. */
  usedBy?: string
  /** When Ramu removes a scratchpad by itself, while that is still ahead. */
  goesAt?: number
  /** When a file Ramu may delete by age was last written. */
  modifiedAt?: number
  /** Whether Ramu can remove it from Free up space. */
  removable: boolean
  undo: StorageUndo
  /** The disk it is on, by {@link StorageDiskUse.id}; absent from hosts that report one disk. */
  disk?: string
  /**
   * Its files may share their blocks with others: a package manager clones or links what it installs. Removing it can
   * free less than `bytes`.
   */
  shares?: boolean
  /** A worktree's branch, or the start of the commit it is at. */
  branch?: string
  /** A worktree whose commits are already on the default branch. */
  merged?: boolean
  /** A leftover project folder that holds no file. */
  empty?: boolean
  /** Why it stays, where that is not its work: something uses it, or it is not Ramu's. Copy to translate. */
  blocked?: { text: string; values?: Record<string, string> }
}

export interface StorageDisk {
  freeBytes: number
  totalBytes: number
}

/** What Ramu uses a disk for. */
export type StorageUse = 'data' | 'worktrees' | 'scratchpads' | 'repositories'

/** Copy to translate where it is shown. */
export const STORAGE_USE_LABEL: Record<StorageUse, string> = {
  data: 'Ramu’s data',
  worktrees: 'Worktrees',
  scratchpads: 'Scratchpads',
  repositories: 'Repositories',
}

/** One disk Ramu keeps something on, or that holds an added repository. */
export interface StorageDiskUse {
  /** Tells one disk from another; volumes that share their free space are one disk. */
  id: string
  /** As the person knows it; absent where the system has no name for its own disk. */
  name?: string
  /** Null while the disk is not connected or does not answer. */
  space: StorageDisk | null
  low: boolean
  critical: boolean
  uses: StorageUse[]
  /** What Ramu holds there, as in {@link StorageSnapshot}. */
  ramuBytes: number
  totals: Partial<Record<StorageCategory, number>>
  scratchpadBytes?: number
}

export interface StorageSnapshot {
  /** Every disk Ramu uses, fullest first; absent from older hosts, see {@link storageDisks}. */
  disks?: StorageDiskUse[]
  /**
   * The disk worktrees go to by default. It and `low`, `critical`, `ramuBytes`, `totals` and `scratchpadBytes` are what
   * apps from before `disks` show, all of this one disk.
   */
  disk: StorageDisk | null
  /** Low enough to raise a row in Needs you. */
  low: boolean
  /** So low that work nobody asked for just now waits. */
  critical: boolean
  /** Every byte Ramu holds there that was measured. */
  ramuBytes: number
  totals: Partial<Record<StorageCategory, number>>
  /** What threads' scratchpads hold, already part of `totals.caches`; absent from hosts without scratchpads. */
  scratchpadBytes?: number
  /** Everything measured, biggest first. */
  items: StorageItem[]
  /** When the figures were measured; 0 before the first measurement. */
  measuredAt: number
  /** A measurement is under way; the figures are the previous one's. */
  measuring: boolean
  /**
   * The host takes `asSafe` in `storage.free` and keeps what stopped being safe, so these figures can be offered while
   * newer ones are measured. Absent from older hosts.
   */
  checksOnFree?: boolean
}

/** What the host reports with its memory reading while its disk is low, for Needs you. */
export interface LowDisk {
  /** The disk's name, when the host uses more than one. */
  name?: string
  freeBytes: number
  totalBytes: number
  /** What Free up space would remove without asking about anyone's work. */
  safeBytes: number
  /** Removing those may free less, since some share their files. */
  safeUpTo?: boolean
  critical: boolean
}

const GB = 1024 ** 3

/**
 * Low means under a tenth of the disk, capped at 20 GB so a large disk is not called low with plenty left, or under
 * 5 GB whatever its size: an install and a build in a few worktrees use that.
 */
export function isLowDisk(disk: StorageDisk | null): boolean {
  if (!disk || disk.totalBytes <= 0) return false
  return disk.freeBytes < Math.min(disk.totalBytes * 0.1, 20 * GB) || disk.freeBytes < 5 * GB
}

/**
 * How little may be free before a disk counts as nearly full: 2% of it, at least 3 GB (a tenth of a disk under 30 GB)
 * and at most 10 GB. One more install could fill it then, so work that would write to it waits.
 */
export const diskFullLine = ({ totalBytes }: StorageDisk): number =>
  Math.min(10 * GB, Math.max(totalBytes * 0.02, Math.min(3 * GB, totalBytes * 0.1)))

/** The disks of a snapshot; an older host reports one, with everything on it. */
export function storageDisks(snapshot: StorageSnapshot): StorageDiskUse[] {
  if (snapshot.disks) return snapshot.disks
  const { disk: space, low, critical, ramuBytes, totals, scratchpadBytes } = snapshot
  if (!space) return []
  return [
    { id: '', space, low, critical, uses: [], ramuBytes, totals, ...(scratchpadBytes ? { scratchpadBytes } : {}) },
  ]
}

/** Fullest first by the share that is free; one that is not connected comes last. */
export const fullestFirst = (a: Pick<StorageDiskUse, 'space'>, b: Pick<StorageDiskUse, 'space'>): number => {
  const share = ({ space }: Pick<StorageDiskUse, 'space'>) =>
    space && space.totalBytes > 0 ? space.freeBytes / space.totalBytes : Infinity
  const [left, right] = [share(a), share(b)]
  return left === right ? 0 : left - right
}

export const isCriticalDisk = (disk: StorageDisk | null): boolean =>
  !!disk && disk.totalBytes > 0 && disk.freeBytes < diskFullLine(disk)

/** Changes that are not committed, or commits on no remote and not on the default branch. */
export const hasUnsavedWork = (item: Pick<StorageItem, 'category' | 'work'>) =>
  item.category === 'worktree' && item.work !== 'saved'

/**
 * A worktree in Ramu's folder that belongs to no thread: made with Git directly, or left by a deleted thread. Never
 * checked for the person.
 */
export const isLooseWorktree = (item: Pick<StorageItem, 'category' | 'thread'>): boolean =>
  item.category === 'worktree' && item.thread === 'none'

/**
 * Safe to remove without asking about anyone's work: a worktree whose thread is archived, done or landed and whose work
 * is all pushed or merged; a build cache Git ignores, unless its thread is working now; and old updates and logs, which
 * nothing reads again; and pictures and recordings, which are removable only once past the age the person chose; and
 * leftover project folders with nothing in them. Trash is not: the person put things there to get them back.
 */
export function isSafeToFree(item: StorageItem): boolean {
  if (!item.removable || item.busy || item.held) return false
  switch (item.category) {
    case 'caches':
      return isScratchpadItem(item) && item.thread !== 'active'
    case 'worktree':
      return item.work === 'saved' && (item.thread === 'archived' || item.thread === 'done' || item.thread === 'landed')
    case 'build-cache':
    case 'updates':
    case 'logs':
    case 'screenshots':
    case 'recordings':
      return true
    default:
      return isUnlinkedItem(item) && !!item.empty
  }
}

/**
 * A folder beside a removed worktree with files an agent left in it, listed as trash so apps from before it was shown
 * put it with what cannot be undone; its id holds its path.
 */
export const LEFTOVER = 'leftover:'
export const isLeftoverItem = (item: Pick<StorageItem, 'id'>): boolean => item.id.startsWith(LEFTOVER)

/**
 * A folder in the Ramu folder that no project is linked to. It goes to Ramu's trash, so it can be restored and frees
 * nothing yet. Listed as trash for apps from before it was shown; its id holds its path.
 */
export const UNLINKED = 'unlinked:'
export const isUnlinkedItem = (item: Pick<StorageItem, 'id'>): boolean => item.id.startsWith(UNLINKED)

/**
 * A thread's scratchpad, listed among Ramu's other caches so apps from before scratchpads show it under a kind they
 * know; its id names the thread.
 */
export const isScratchpadItem = (item: Pick<StorageItem, 'id'>): boolean => item.id.startsWith('scratchpad:')

/**
 * The breakdown apps show: each kind holding something, biggest kinds first as they usually are, with threads'
 * scratchpads apart from Ramu's other caches, which count them. Labels are copy to translate.
 */
export function storageBreakdown(
  snapshot: Pick<StorageSnapshot, 'totals' | 'scratchpadBytes'>,
): { key: string; label: string; bytes: number }[] {
  const scratchpads = snapshot.scratchpadBytes ?? 0
  return STORAGE_CATEGORIES.flatMap((category) => {
    const bytes = (snapshot.totals[category] ?? 0) - (category === 'caches' ? scratchpads : 0)
    const row = bytes > 0 ? [{ key: category, label: STORAGE_CATEGORY_LABEL[category], bytes }] : []
    return category === 'caches' && scratchpads > 0
      ? [{ key: 'scratchpads', label: 'Scratchpads', bytes: scratchpads }, ...row]
      : row
  })
}

const HOUR = 3_600_000
/** With the disk low, an open thread's build caches go too once nobody wrote in it for this long. */
export const RECLAIM_IDLE_CACHE_MS = 24 * HOUR

/** How long the person has Ramu wait before it removes things by itself; 0 is Never. */
export interface ReclaimLimits {
  worktreeDays: number
  cacheHours: number
  appFilesDays: number
  mediaDays: number
}

/** A scratchpad outlives its thread's finish by this long, so the person has time to look at what is in it. */
export const SCRATCHPAD_KEEP_MS = 7 * 24 * HOUR

/** What reclaim knows of a thread beyond the measurement: when someone last wrote in it, and whether it is held. */
export interface ReclaimThread {
  lastActiveAt: number
  /** Pinned or kept. */
  held: boolean
}

/**
 * What Ramu frees by itself, never anything holding work not committed and pushed, after the person's waits: the build
 * caches and worktree of a thread that is archived, done or landed, once nobody wrote in it for that long; the
 * scratchpads of archived and deleted threads, and of done ones after the worktree wait; old app
 * files; and old screenshots and recordings. With the disk low, a finished thread's caches go after an hour at most, and
 * the caches of open threads idle for a day and of folders no thread uses go too, unless caches are never cleared; `low`
 * tells which items are on such a disk, since freeing another one would not help. A
 * busy, shared, pinned or kept thread's folders stay; `threads` is read now, the items may be minutes old, and freeing
 * checks each again.
 */
export function reclaimable(
  items: readonly StorageItem[],
  threads: ReadonlyMap<string, ReclaimThread>,
  lowOn: (item: StorageItem) => boolean,
  now: number,
  limits: ReclaimLimits,
): string[] {
  const finished = (state: StorageThreadState | undefined) =>
    state === 'archived' || state === 'done' || state === 'landed'
  const chosen = items.filter((item) => {
    if (!item.removable || item.busy || item.held) return false
    if (item.category === 'screenshots' || item.category === 'recordings') return limits.mediaDays > 0
    if (item.category === 'updates' || item.category === 'logs')
      return (
        limits.appFilesDays > 0 &&
        item.modifiedAt !== undefined &&
        now - item.modifiedAt >= limits.appFilesDays * 24 * HOUR
      )
    // A scratchpad holds only what an agent made along the way: it goes with an archived or deleted thread, and with a
    // done one after the same wait as its worktree.
    if (item.category === 'caches') {
      if (!isScratchpadItem(item)) return false
      if (item.thread === 'none') return true
      const owner = item.taskId ? threads.get(item.taskId) : undefined
      if (!owner || owner.held) return false
      // Screenshots and recordings an agent left there are what the person may still want to see.
      if (now - owner.lastActiveAt < SCRATCHPAD_KEEP_MS) return false
      if (item.thread === 'archived') return true
      return (
        item.thread === 'done' && limits.worktreeDays > 0 && now - owner.lastActiveAt >= limits.worktreeDays * 24 * HOUR
      )
    }
    const cache = item.category === 'build-cache'
    if (cache ? !limits.cacheHours : item.category !== 'worktree' || !limits.worktreeDays) return false
    const low = lowOn(item)
    if (item.thread === 'none') return low && cache
    const thread = item.taskId ? threads.get(item.taskId) : undefined
    if (!thread || thread.held) return false
    const idle = now - thread.lastActiveAt
    if (!cache) return isSafeToFree(item) && idle >= limits.worktreeDays * 24 * HOUR
    return finished(item.thread)
      ? idle >= (low ? Math.min(limits.cacheHours, 1) : limits.cacheHours) * HOUR
      : low && idle >= RECLAIM_IDLE_CACHE_MS
  })
  // A cache inside a worktree that goes, goes with it.
  const trees = chosen.filter((item) => item.category === 'worktree')
  return chosen
    .filter(
      (item) =>
        item.category !== 'build-cache' ||
        !trees.some((tree) => item.path === tree.path || item.path.startsWith(`${tree.path}/`)),
    )
    .map((item) => item.id)
}

/** Free up space starts with the safe items checked; anything holding unsaved work is never checked for the person. */
export const preselected = (items: readonly StorageItem[]): string[] =>
  items.filter((item) => isSafeToFree(item) && !hasUnsavedWork(item)).map((item) => item.id)

/** What the person changed in Free up space: safe items they unchecked and others they checked. */
export interface FreeChoice {
  unchecked: readonly string[]
  checked: readonly string[]
}

/**
 * The checked items for the current measurement. The list changes while it is open (a thread finishes, a worktree goes),
 * so whatever is safe now is checked unless the person unchecked it, and an item no longer listed drops out.
 */
export function checkedItems(items: readonly StorageItem[], choice: FreeChoice): string[] {
  const listed = new Set(items.map((item) => item.id))
  const safe = preselected(items).filter((id) => !choice.unchecked.includes(id))
  return [...new Set([...safe, ...choice.checked.filter((id) => listed.has(id))])]
}

/**
 * A build cache inside a worktree is counted in that worktree too; this many bytes are freed by the chosen items
 * together, so choosing both does not count the cache twice.
 */
export function selectedBytes(items: readonly StorageItem[], ids: readonly string[]): number {
  const chosen = new Set(ids)
  const worktrees = items.filter((item) => item.category === 'worktree' && chosen.has(item.id))
  return items
    .filter((item) => chosen.has(item.id))
    .filter(
      (item) =>
        item.category !== 'build-cache' ||
        !worktrees.some((tree) => item.path === tree.path || item.path.startsWith(`${tree.path}/`)),
    )
    .reduce((sum, item) => sum + item.bytes, 0)
}

/** Copy to translate: what removing an item does to it, so nothing reads as recoverable that is not. */
export const STORAGE_UNDO_TEXT: Record<StorageUndo, string> = {
  rebuilt: 'Can’t be undone; the next install or build makes it again',
  downloaded: 'Can’t be undone; Ramu downloads the update again if needed',
  'on-remote': 'Can’t be undone here; its commits stay on the remote or the default branch',
  'kept-in-git': 'Its changes are kept in Git, so a thread can bring them back',
  none: 'Can’t be undone',
}

/** The thread that asks an agent tool to free space, and the threads it started or follows. */
export interface StorageCaller {
  taskId: string
  related: ReadonlySet<string>
}

/**
 * A thread may free its own build caches, and safe items of the threads it started or follows. Anything else it asks
 * for, and anything with unsaved work, goes to the person's approval card.
 */
export function storageFreeDecision(caller: StorageCaller, item: StorageItem): 'allow' | 'ask' | 'refuse' {
  // A leftover folder may be the person's own, so only they choose it.
  if (!item.removable || isUnlinkedItem(item)) return 'refuse'
  if (item.category === 'build-cache' && item.taskId === caller.taskId) return 'allow'
  if (hasUnsavedWork(item) || !isSafeToFree(item)) return 'ask'
  return item.taskId && caller.related.has(item.taskId) ? 'allow' : 'ask'
}

/** One line per item for the approval card and tool results. */
export const storageItemLine = (item: StorageItem) =>
  `${item.label} (${isLeftoverItem(item) ? 'Folder a thread left behind' : STORAGE_CATEGORY_LABEL[item.category]}, ${memorySize(item.bytes)})${
    hasUnsavedWork(item)
      ? ` — ${item.work === 'unpushed' ? 'commits not pushed' : 'changes not committed'}`
      : item.only?.why === 'files'
        ? ` — holds ${item.only.name}`
        : item.only
          ? ` — may be the only copy: ${item.only.name || 'too many files to check'}`
          : item.usedBy
            ? ` — used by the thread ${item.usedBy}`
            : isLooseWorktree(item)
              ? ` — belongs to no thread, branch ${item.branch ?? 'unknown'}, ${item.merged ? 'merged' : 'pushed'}`
              : ''
  }`

/** What the items free: all but leftover project folders, which the trash still holds. */
export const freedBytes = (items: readonly StorageItem[], ids: readonly string[]): number =>
  selectedBytes(
    items.filter((item) => !isUnlinkedItem(item)),
    ids,
  )

/** The result of a Free up space run. */
export interface StorageFreeResult {
  freedBytes: number
  /** Some of it shares files with others, so the disk may have less more room than `freedBytes`. */
  upTo?: boolean
  /** Leftover project folders moved to Ramu's trash, which frees nothing yet. */
  trashed?: number
  removed: { id: string; label: string; bytes: number; undo: StorageUndo; keptAt?: string }[]
  skipped: { id: string; label: string; reason: string }[]
}

/** A size, or "up to" it where removing may free less. `say` translates. */
export const sizeText = (
  bytes: number,
  upTo: boolean | undefined,
  say: (text: string, values?: Record<string, string | number>) => string,
): string => (upTo ? say('up to {0}', { 0: memorySize(bytes) }) : memorySize(bytes))

/** What a Free up space run did: what the host freed, and what it left and why. `say` translates. */
export function freedSummary(
  result: StorageFreeResult,
  say: (text: string, values?: Record<string, string | number>) => string,
): string {
  const moved = result.trashed ?? 0
  const freed = [
    ...(result.removed.length > moved || !moved
      ? [say('Freed {0}', { 0: sizeText(result.freedBytes, result.upTo, say) })]
      : []),
    ...(moved === 1
      ? [say('Moved 1 folder to Ramu’s trash')]
      : moved
        ? [say('Moved {0} folders to Ramu’s trash', { 0: moved })]
        : []),
  ].join(' · ')
  if (!result.skipped.length) return freed
  const left = result.skipped
    .slice(0, 2)
    .map((entry) => `${entry.label} (${say(entry.reason)})`)
    .join(', ')
  return `${freed} · ${say('{0} left as they were: {1}', { 0: result.skipped.length, 1: left })}`
}

/** The Needs you line under "disk almost full". Copy to translate where it is shown. */
export function lowDiskDetail(low: LowDisk): { text: string; values: Record<string, string | number> }[] {
  const lines: { text: string; values: Record<string, string | number> }[] = [
    {
      text: low.name ? '{2}: {0} free of {1}' : '{0} free of {1}',
      values: {
        0: memorySize(low.freeBytes),
        1: memorySize(low.totalBytes),
        ...(low.name ? { 2: low.name } : {}),
      },
    },
  ]
  if (low.safeBytes > 0)
    lines.push({
      text: low.safeUpTo ? 'Up to {0} can be freed safely' : '{0} can be freed safely',
      values: { 0: memorySize(low.safeBytes) },
    })
  return lines
}

/** Folder names that hold only what an install or a build makes again. */
export const CACHE_NAMES: ReadonlySet<string> = new Set([
  'node_modules',
  '.turbo',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.parcel-cache',
  '.vite',
  '.cache',
  '.expo',
  '.gradle',
  '.pnpm-store',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.venv',
  'dist',
  'build',
  'out',
  'target',
  'coverage',
  'DerivedData',
  'Pods',
])

/**
 * The build caches among the ignored entries `git ls-files --others --ignored --exclude-standard --directory -z` lists:
 * folders Git ignores whose name is a known cache. Ignored files such as `.env` are never among them, and a cache
 * inside another is counted with the outer one.
 */
export function buildCacheDirs(listing: string): string[] {
  const dirs = listing
    .split('\0')
    .filter((entry) => entry.endsWith('/'))
    .map((entry) => entry.slice(0, -1))
    .filter((entry) => entry && !entry.startsWith('/') && !entry.split('/').includes('..'))
    .filter((entry) => CACHE_NAMES.has(entry.split('/').at(-1)!))
    .sort()
  return dirs.filter((dir, index) => !dirs.slice(0, index).some((outer) => dir.startsWith(`${outer}/`)))
}

/** `du -sk` output: kilobytes and a path per line. */
export function parseDu(stdout: string): Map<string, number> {
  const sizes = new Map<string, number>()
  for (const line of stdout.split('\n')) {
    const match = /^(\d+)\t(.+)$/.exec(line)
    if (match) sizes.set(match[2]!, Number(match[1]) * 1024)
  }
  return sizes
}
