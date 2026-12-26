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
 * otherwise. `none` is a folder in Ramu's worktrees no thread uses any more.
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
  /** When a file Ramu may delete by age was last written. */
  modifiedAt?: number
  /** Whether Ramu can remove it from Free up space. */
  removable: boolean
  undo: StorageUndo
}

export interface StorageDisk {
  freeBytes: number
  totalBytes: number
}

export interface StorageSnapshot {
  disk: StorageDisk | null
  /** Low enough to raise a row in Needs you. */
  low: boolean
  /** So low that work nobody asked for just now waits. */
  critical: boolean
  /** Every byte Ramu holds that was measured. */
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
  /** The disk's name, when it is not the one the system is on. */
  name?: string
  freeBytes: number
  totalBytes: number
  /** What Free up space would remove without asking about anyone's work. */
  safeBytes: number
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

export const isCriticalDisk = (disk: StorageDisk | null): boolean =>
  !!disk && disk.totalBytes > 0 && disk.freeBytes < diskFullLine(disk)

/** Changes that are not committed, or commits on no remote and not on the default branch. */
export const hasUnsavedWork = (item: Pick<StorageItem, 'category' | 'work'>) =>
  item.category === 'worktree' && item.work !== 'saved'

/**
 * Safe to remove without asking about anyone's work: a worktree whose thread is archived, done or landed and whose work
 * is all pushed or merged; a build cache Git ignores, unless its thread is working now; and old updates and logs, which
 * nothing reads again; and pictures and recordings, which are removable only once past the age the person chose. Trash is
 * not: the person put things there to get them back.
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
      return false
  }
}

/**
 * A thread's scratchpad, listed among Ramu's other caches so apps from before scratchpads show it under a kind they
 * know; its id names the thread.
 */
export const isScratchpadItem = (item: Pick<StorageItem, 'id'>): boolean => item.id.startsWith('scratchpad:')

/** A scratchpad item's name as copy to translate, or null for any other item. */
export function scratchpadItemName(item: StorageItem): { text: string; values: Record<string, string> } | null {
  if (!isScratchpadItem(item)) return null
  return item.thread === 'none'
    ? { text: item.label, values: {} }
    : { text: 'Scratchpad · {0}', values: { 0: item.label } }
}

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
 * the caches of open threads idle for a day and of folders no thread uses go too, unless caches are never cleared. A
 * busy, shared, pinned or kept thread's folders stay; `threads` is read now, the items may be minutes old, and freeing
 * checks each again.
 */
export function reclaimable(
  items: readonly StorageItem[],
  threads: ReadonlyMap<string, ReclaimThread>,
  low: boolean,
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

/** The removable items, those safe first, each kind biggest first. */
export const freeCandidates = (items: readonly StorageItem[]) =>
  items
    .filter((item) => item.removable)
    .sort((a, b) => Number(isSafeToFree(b)) - Number(isSafeToFree(a)) || b.bytes - a.bytes)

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

/** The chosen items that hold unsaved work, which the person confirms one by one. */
export const needsConfirmation = (items: readonly StorageItem[], ids: readonly string[]) =>
  items.filter((item) => ids.includes(item.id) && hasUnsavedWork(item))

/** Copy to translate: what removing an item does to it, so nothing reads as recoverable that is not. */
export const STORAGE_UNDO_TEXT: Record<StorageUndo, string> = {
  rebuilt: 'Can’t be undone; the next install or build makes it again',
  downloaded: 'Can’t be undone; Ramu downloads the update again if needed',
  'on-remote': 'Can’t be undone here; its commits stay on the remote or the default branch',
  'kept-in-git': 'Its changes are kept in Git, so a thread can bring them back',
  none: 'Can’t be undone',
}

/**
 * Copy to translate: Free up space's group headings. Items are grouped by what removing them does, so the undo is said
 * once per group and every row stays one line.
 */
export const STORAGE_UNDO_GROUP: Record<StorageUndo, string> = {
  rebuilt: 'The next install or build makes it again',
  'on-remote': 'Its commits stay on the remote or the default branch',
  'kept-in-git': 'Its changes are kept in Git, so a thread can bring them back',
  downloaded: 'Ramu downloads the update again if needed',
  none: 'Can’t be undone',
}

/** Group order: what comes back by itself first, what is gone for good last. */
const UNDO_ORDER: readonly StorageUndo[] = ['rebuilt', 'on-remote', 'kept-in-git', 'downloaded', 'none']

export interface StorageUndoGroup {
  undo: StorageUndo
  /** In {@link freeCandidates} order: safe first, then biggest. */
  items: StorageItem[]
  /** What removing every item would free, a cache inside a listed worktree counted once. */
  bytes: number
  /** Some item holds work not committed or pushed; the group is drawn in the need colour. */
  unsaved: boolean
}

/** The removable items grouped by what removing them does, empty groups left out. */
export function groupByUndo(items: readonly StorageItem[]): StorageUndoGroup[] {
  const candidates = freeCandidates(items)
  return UNDO_ORDER.flatMap((undo) => {
    const group = candidates.filter((item) => item.undo === undo)
    if (!group.length) return []
    return [
      {
        undo,
        items: group,
        bytes: selectedBytes(
          group,
          group.map((item) => item.id),
        ),
        unsaved: group.some(hasUnsavedWork),
      },
    ]
  })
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
  if (!item.removable) return 'refuse'
  if (item.category === 'build-cache' && item.taskId === caller.taskId) return 'allow'
  if (hasUnsavedWork(item) || !isSafeToFree(item)) return 'ask'
  return item.taskId && caller.related.has(item.taskId) ? 'allow' : 'ask'
}

/** One line per item for the approval card and tool results. */
export const storageItemLine = (item: StorageItem) =>
  `${item.label} (${STORAGE_CATEGORY_LABEL[item.category]}, ${memorySize(item.bytes)})${
    hasUnsavedWork(item) ? ` — ${item.work === 'unpushed' ? 'commits not pushed' : 'changes not committed'}` : ''
  }`

/** The result of a Free up space run. */
export interface StorageFreeResult {
  freedBytes: number
  removed: { id: string; label: string; bytes: number; undo: StorageUndo; keptAt?: string }[]
  skipped: { id: string; label: string; reason: string }[]
}

/**
 * The items in the order the person already sees them, new ones after, so newer figures for an open list move no row
 * from under their pointer or finger.
 */
export function keepOrder(order: readonly string[], items: readonly StorageItem[]): StorageItem[] {
  const rank = new Map(order.map((id, index) => [id, index]))
  return [...items].sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length))
}

/** What a Free up space run did: what the host freed, and what it left and why. `say` translates. */
export function freedSummary(
  result: StorageFreeResult,
  say: (text: string, values?: Record<string, string | number>) => string,
): string {
  const freed = say('Freed {0}', { 0: memorySize(result.freedBytes) })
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
  if (low.safeBytes > 0) lines.push({ text: '{0} can be freed safely', values: { 0: memorySize(low.safeBytes) } })
  return lines
}

/** Folder names that hold only what an install or a build makes again. */
const CACHE_NAMES = new Set([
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
