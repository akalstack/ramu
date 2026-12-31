import {
  hasUnsavedWork,
  isSafeToFree,
  isLeftoverItem,
  isLooseWorktree,
  isScratchpadItem,
  isUnlinkedItem,
  freedBytes,
  preselected,
  selectedBytes,
  sizeText,
  checkedItems,
  type FreeChoice,
  type StorageItem,
} from './storage'

/** What Free up space shows on the desktop and the phone: its groups, one row a thread, and what checking a group takes. */

/** Copy to translate where it is shown. */
export interface Copy {
  text: string
  values?: Record<string, string>
}

/**
 * `safe` comes back by itself or is needed by no one, `loose` is a worktree of no thread, `unsaved` holds work only here,
 * `unlinked` is a folder in the Ramu folder that goes to the trash, `gone` cannot be undone.
 */
export type FreeGroupKey = 'safe' | 'loose' | 'unsaved' | 'unlinked' | 'gone'

export const FREE_GROUP: Record<FreeGroupKey, { title: string; line: string }> = {
  safe: { title: 'Safe to remove', line: 'Made again when needed, or no longer used.' },
  loose: { title: 'Worktrees without a thread', line: 'Made with Git directly, or left by a deleted thread.' },
  unsaved: { title: 'Holds work that is not pushed', line: 'The folder goes; its changes stay in Git.' },
  unlinked: {
    title: 'Leftover project folders',
    line: 'Not linked to any project. They go to the trash, and you can restore them from here.',
  },
  gone: { title: 'Can’t be undone', line: 'Gone for good.' },
}

export interface FreeRow {
  /** Stable across measurements, so an open row and its place survive a refresh. */
  key: string
  /** A thread's title or a file's name, shown as is; `copy` where it is Ramu's own wording. */
  title: string
  copy?: boolean
  project?: string
  /** A worktree's branch, where no thread says what it is for. */
  branch?: string
  /** Biggest first. Unfolds to them when there are several. */
  items: StorageItem[]
  /** What the row adds to the group's total, nothing in it counted twice. */
  bytes: number
}

export interface FreeGroup {
  key: FreeGroupKey
  /** Biggest first. */
  rows: FreeRow[]
  bytes: number
}

/** Smaller than this shows as 0 MB and frees nothing worth a row, such as an empty trash. */
export const WORTH_FREEING = 1024 * 1024
/** Rows a group shows before the rest fold under Show more. */
const ROWS_SHOWN = 6
const SCRATCHPADS = 'scratchpads'
const APP_FILES = 'app-files'
const EMPTY_FOLDERS = 'empty-folders'

const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)

/** The build caches that go with a worktree. */
const cachesIn = (tree: StorageItem, items: readonly StorageItem[]) =>
  tree.category === 'worktree'
    ? items.filter((item) => item.category === 'build-cache' && inside(item.path, tree.path))
    : []

/** What Free up space can remove now. What a working thread uses is counted apart, by {@link inUse}. */
export const freeable = (items: readonly StorageItem[]): StorageItem[] =>
  items.filter(
    (item) =>
      item.removable &&
      !item.busy &&
      (item.bytes >= WORTH_FREEING || hasUnsavedWork(item) || isLeftoverItem(item) || isUnlinkedItem(item)),
  )

/** What Free up space lists: what it can remove, and the worktrees of no thread that stay, with why. */
export const listed = (items: readonly StorageItem[]): StorageItem[] => {
  const removable = new Set(freeable(items))
  return items.filter((item) => removable.has(item) || (isLooseWorktree(item) && !item.removable))
}

/**
 * What a disk holds beside the groups, so the figures of the page add up to what Ramu holds: working threads' folders,
 * other open threads' folders, and the rest, such as attachments and the app's own caches.
 */
export function staying(items: readonly StorageItem[], ramuBytes: number): { text: string; bytes: number }[] {
  const using = inUse(items).bytes
  const open = items.filter((item) => item.thread === 'active' && !item.busy)
  const removable = new Set(freeable(open).map((item) => item.id))
  // An open thread's caches can go, so they are listed above and not here again.
  const openBytes =
    selectedBytes(
      open,
      open.map((item) => item.id),
    ) - selectedBytes(open, [...removable])
  const groups = freeGroups(items).reduce((sum, group) => sum + group.bytes, 0)
  return [
    { text: 'In use by working threads', bytes: using },
    { text: 'Folders of open threads', bytes: openBytes },
    { text: 'Everything else Ramu keeps', bytes: ramuBytes - groups - using - openBytes },
  ].filter((row) => row.bytes >= WORTH_FREEING)
}

type Say = (text: string, values?: Record<string, string | number>) => string

/** A disk where it is listed; only a system without a name for its own disk has none. */
export const diskLabel = (disk: { name?: string }, say: Say): string => disk.name || say('System disk')

/** The disks something in the list is on, to filter by; one is nothing to filter. */
export const listedDisks = <D extends { id: string }>(items: readonly StorageItem[], disks: readonly D[]): D[] => {
  const on = new Set(listed(items).map((item) => item.disk))
  return disks.filter((disk) => on.has(disk.id))
}

/** Where a row's folders are, said only on a host with several disks. */
export const rowDisks = (row: Pick<FreeRow, 'items'>, disks: readonly { id: string; name?: string }[], say: Say) =>
  disks.length > 1
    ? disks
        .filter((disk) => row.items.some((item) => item.disk === disk.id))
        .map((disk) => diskLabel(disk, say))
        .join(', ')
    : ''

/** What the chosen items free, as "up to" where some share their files with others. */
export function chosenSize(items: readonly StorageItem[], chosen: readonly string[], say: Say): string {
  const shares = items.some((item) => item.shares && chosen.includes(item.id))
  return sizeText(freedBytes(items, chosen), shares, say)
}

/** The checked items' size on each disk, for a button that says what is freed where. `say` translates. */
export function removeText(
  items: readonly StorageItem[],
  chosen: readonly string[],
  disks: readonly { id: string; name?: string }[],
  say: Say,
): string {
  const checked = items.filter((item) => chosen.includes(item.id))
  // Folders that go to the trash free nothing yet, so they add no size.
  const picked = checked.filter((item) => !isUnlinkedItem(item))
  if (checked.length && !picked.length) return say('Move to the trash')
  const size = (on: readonly StorageItem[]) =>
    chosenSize(
      on,
      on.map((item) => item.id),
      say,
    )
  const parts =
    disks.length > 1
      ? disks.flatMap((disk) => {
          const on = picked.filter((item) => item.disk === disk.id)
          return on.length ? [say('{0} from {1}', { 0: size(on), 1: disk.name || say('the system disk') })] : []
        })
      : []
  return say('Remove {0}', { 0: parts.length ? parts.join(', ') : size(picked) })
}

/** What working threads hold, which stays until they are done. */
export function inUse(items: readonly StorageItem[]): { threads: number; bytes: number } {
  const busy = items.filter((item) => item.busy)
  return {
    threads: new Set(busy.map((item) => item.taskId)).size,
    bytes: selectedBytes(
      busy,
      busy.map((item) => item.id),
    ),
  }
}

/** Why checking a whole group leaves an item out, which then is only removed when checked by itself; null for the rest. */
export function leftOut(item: StorageItem): Copy | null {
  if (item.blocked) return item.blocked
  if (hasUnsavedWork(item))
    return {
      text: item.work === 'unpushed' ? 'Not pushed' : item.work === 'uncommitted' ? 'Not committed' : 'Unreadable',
    }
  if (item.only)
    return item.only.why === 'repository'
      ? { text: 'Work only here: {0}', values: { 0: item.only.name } }
      : item.only.why === 'key'
        ? { text: 'Holds a key: {0}', values: { 0: item.only.name } }
        : item.only.why === 'files'
          ? { text: 'Holds {0}', values: { 0: item.only.name } }
          : { text: 'Too many files to check' }
  if (item.usedBy) return { text: 'Used by {0}', values: { 0: item.usedBy } }
  // A scratchpad is also held for its first week, which is no reason to leave it out.
  if (item.kept || (item.held && !isScratchpadItem(item))) return { text: 'Pinned or kept' }
  return null
}

const groupOf = (item: StorageItem): FreeGroupKey =>
  isLooseWorktree(item)
    ? 'loose'
    : hasUnsavedWork(item)
      ? 'unsaved'
      : isUnlinkedItem(item)
        ? 'unlinked'
        : isScratchpadItem(item) || item.category === 'trash'
          ? 'gone'
          : 'safe'

/** What to call an item inside its row: a thread's folder without the thread's name, which the row already says. */
export function itemName(item: StorageItem, row: Pick<FreeRow, 'title'>): { title: string; copy?: boolean } {
  if (item.category === 'worktree') return { title: 'Worktree', copy: true }
  if (isUnlinkedItem(item)) return { title: item.label }
  const prefix = `${row.title} · `
  if (item.category === 'build-cache' && item.label.startsWith(prefix))
    return { title: item.label.slice(prefix.length) }
  // A deleted thread's scratchpad has no title to show, and old media is named by its kind.
  return item.thread === 'none' || item.id.startsWith('old:') || item.category === 'trash'
    ? { title: item.label, copy: true }
    : { title: item.label }
}

function rowOf(item: StorageItem, trees: readonly StorageItem[]): Omit<FreeRow, 'items' | 'bytes'> {
  if (isScratchpadItem(item)) return { key: SCRATCHPADS, title: 'Scratchpads of finished threads', copy: true }
  if (isUnlinkedItem(item))
    return item.empty ? { key: EMPTY_FOLDERS, title: 'Empty folders', copy: true } : { key: item.id, title: item.label }
  if (item.category === 'logs' || item.category === 'updates')
    return { key: APP_FILES, title: 'Old logs and updates', copy: true }
  if (item.category !== 'worktree' && item.category !== 'build-cache')
    return { key: item.id, title: item.label, copy: true }
  // A folder no thread uses any more is named by where it is, its caches with it.
  const cut = item.category === 'build-cache' ? item.label.lastIndexOf(' · ') : -1
  const title = cut > 0 ? item.label.slice(0, cut) : item.label
  const tree = trees.find((entry) => inside(item.path, entry.path))
  return {
    key: item.taskId ? `thread:${item.taskId}` : `folder:${tree?.path ?? title}`,
    title,
    ...(item.projectName ? { project: item.projectName } : {}),
    ...(isLooseWorktree(item) && item.branch ? { branch: item.branch } : {}),
  }
}

/** What is safe about a worktree of no thread: its commits are on the default branch, or at least on a remote. */
export const looseState = (item: StorageItem): Copy | null =>
  isLooseWorktree(item) && item.work === 'saved' ? { text: item.merged ? 'Merged' : 'Pushed' } : null

/** The items in their groups, one row a thread, empty groups left out. */
export function freeGroups(items: readonly StorageItem[]): FreeGroup[] {
  const found = listed(items)
  const trees = items.filter((item) => item.category === 'worktree')
  return (['safe', 'loose', 'unsaved', 'unlinked', 'gone'] as const).flatMap((key) => {
    const rows = new Map<string, FreeRow>()
    for (const item of found) {
      if (groupOf(item) !== key) continue
      const row = rowOf(item, trees)
      const known = rows.get(row.key) ?? { ...row, items: [], bytes: 0 }
      known.items.push(item)
      rows.set(row.key, known)
    }
    if (!rows.size) return []
    const listed = [...rows.values()].map((row) => {
      const members = [...row.items].sort((a, b) => b.bytes - a.bytes)
      // The caches of a worktree that is not pushed are safe, so they are counted there and not here again.
      const elsewhere = members
        .flatMap((item) => cachesIn(item, found))
        .filter((cache) => !members.some((item) => item.id === cache.id))
        .reduce((sum, cache) => sum + cache.bytes, 0)
      return {
        ...row,
        items: members,
        bytes: Math.max(
          0,
          selectedBytes(
            members,
            members.map((item) => item.id),
          ) - elsewhere,
        ),
      }
    })
    listed.sort((a, b) => b.bytes - a.bytes)
    return [{ key, rows: listed, bytes: listed.reduce((sum, row) => sum + row.bytes, 0) }]
  })
}

/** Rows in the order the person already sees them, new ones after, so newer figures move none. */
export function keepRows(order: readonly string[], rows: readonly FreeRow[]): FreeRow[] {
  const rank = new Map(order.map((key, index) => [key, index]))
  return [...rows].sort((a, b) => (rank.get(a.key) ?? order.length) - (rank.get(b.key) ?? order.length))
}

/** The rows shown at first and those under Show more; a single one left over is not worth folding. */
export const foldRows = (rows: readonly FreeRow[]): { shown: FreeRow[]; more: FreeRow[] } =>
  rows.length <= ROWS_SHOWN + 1
    ? { shown: [...rows], more: [] }
    : { shown: rows.slice(0, ROWS_SHOWN), more: rows.slice(ROWS_SHOWN) }

/**
 * Checks or unchecks items. A worktree takes the caches inside it along, so checking it checks them, and unchecking one
 * of them unchecks it.
 */
export function setChecked(
  items: readonly StorageItem[],
  choice: FreeChoice,
  ids: readonly string[],
  on: boolean,
): FreeChoice {
  const touched = items.filter((item) => ids.includes(item.id))
  const along = on
    ? touched.flatMap((item) => cachesIn(item, items))
    : items.filter((tree) => cachesIn(tree, touched).length > 0)
  const all = new Set([...touched, ...along].map((item) => item.id))
  const safe = new Set(preselected(items))
  const others = {
    unchecked: choice.unchecked.filter((id) => !all.has(id)),
    checked: choice.checked.filter((id) => !all.has(id)),
  }
  return on
    ? { ...others, checked: [...others.checked, ...[...all].filter((id) => !safe.has(id))] }
    : { ...others, unchecked: [...others.unchecked, ...[...all].filter((id) => safe.has(id))] }
}

export interface GroupCheck {
  /** `all` once everything a click takes is checked, whatever was left out. */
  state: 'all' | 'some' | 'none'
  /** What a click checks: everything not left out. */
  takes: string[]
  /** Items left out that are not checked by themselves. */
  left: number
}

/** The checkbox of a group, of a row or of the whole list. */
export function groupCheck(members: readonly StorageItem[], chosen: readonly string[]): GroupCheck {
  const checked = new Set(chosen)
  const takes = members.filter((item) => !leftOut(item)).map((item) => item.id)
  const some = members.some((item) => checked.has(item.id))
  return {
    state: some && takes.every((id) => checked.has(id)) ? 'all' : some ? 'some' : 'none',
    takes,
    left: members.filter((item) => leftOut(item) && !checked.has(item.id)).length,
  }
}

/** Presses a group's checkbox: takes everything it may, or clears the group once that is checked. */
export function toggleGroup(
  items: readonly StorageItem[],
  choice: FreeChoice,
  members: readonly StorageItem[],
): FreeChoice {
  const check = groupCheck(members, checkedItems(items, choice))
  return check.state === 'all' || !check.takes.length
    ? setChecked(
        items,
        choice,
        members.map((item) => item.id),
        false,
      )
    : setChecked(items, choice, check.takes, true)
}

/** Whether each item of a row is a thing of its own, rather than a part of one thread. */
export const countsEach = (row: Pick<FreeRow, 'key' | 'items'>): boolean =>
  row.items.some((item) => isScratchpadItem(item) || !!item.empty)

/** Things chosen: one a thread however many folders it holds, and one a scratchpad or an empty folder. */
export const chosenCount = (groups: readonly FreeGroup[], chosen: readonly string[]): number => {
  const checked = new Set(chosen)
  return groups
    .flatMap((group) => group.rows)
    .reduce((sum, row) => {
      const count = row.items.filter((item) => checked.has(item.id)).length
      return sum + (countsEach(row) ? count : Math.min(1, count))
    }, 0)
}

/**
 * Chosen items the person confirms once more, since removing them cannot be undone or takes work that is only here. What
 * goes to the trash can come back.
 */
const toConfirm = (items: readonly StorageItem[], chosen: readonly string[]): StorageItem[] =>
  items.filter((item) => chosen.includes(item.id) && !isSafeToFree(item) && !isUnlinkedItem(item))

/** What the host is asked to remove. */
export interface FreeRequest {
  ids: string[]
  /** Items the person agreed to although removing them is not safe: the host refuses those otherwise. */
  confirmed: string[]
  /** Items offered as safe, which the host keeps if they no longer are; absent for a host that does not check. */
  safe?: string[]
}

/** The request for the checked items, with how many the person has to confirm and how many hold unpushed work. */
export function freeRequest(items: readonly StorageItem[], chosen: readonly string[], checksOnFree: boolean) {
  const asking = toConfirm(items, chosen)
  return {
    ids: [...chosen],
    confirmed: asking
      .filter((item) => hasUnsavedWork(item) || isLooseWorktree(item) || isScratchpadItem(item) || isLeftoverItem(item))
      .map((item) => item.id),
    ...(checksOnFree
      ? { safe: items.filter((item) => chosen.includes(item.id) && isSafeToFree(item)).map((item) => item.id) }
      : {}),
    asking: asking.length,
    unsaved: asking.filter(hasUnsavedWork).length,
    trashed: items.filter((item) => chosen.includes(item.id) && isUnlinkedItem(item)).length,
  }
}
