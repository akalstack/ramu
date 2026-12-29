import { expect, it } from 'vitest'
import {
  chosenCount,
  chosenSize,
  foldRows,
  freeable,
  freeGroups,
  freeRequest,
  groupCheck,
  inUse,
  itemName,
  keepRows,
  leftOut,
  listed,
  listedDisks,
  looseState,
  removeText,
  rowDisks,
  setChecked,
  staying,
  toggleGroup,
} from '../src/freeSpace'
import {
  checkedItems,
  freedSummary,
  fullestFirst,
  lowDiskDetail,
  preselected,
  selectedBytes,
  storageDisks,
  storageFreeDecision,
  storageItemLine,
  type FreeChoice,
  type StorageItem,
  type StorageSnapshot,
} from '../src/storage'

const MB = 1024 * 1024
const GB = 1024 * MB
const NONE: FreeChoice = { unchecked: [], checked: [] }

const tree = (taskId: string, bytes: number, over: Partial<StorageItem> = {}): StorageItem => ({
  id: `worktree:${taskId}`,
  category: 'worktree',
  label: `Thread ${taskId}`,
  path: `/w/${taskId}`,
  bytes,
  taskId,
  projectName: 'Shop',
  thread: 'done',
  work: 'saved',
  removable: true,
  undo: 'on-remote',
  ...over,
})
const cache = (taskId: string, name: string, bytes: number, over: Partial<StorageItem> = {}): StorageItem => ({
  id: `cache:/w/${taskId}/${name}`,
  category: 'build-cache',
  label: `Thread ${taskId} · ${name}`,
  path: `/w/${taskId}/${name}`,
  bytes,
  taskId,
  projectName: 'Shop',
  thread: 'done',
  removable: true,
  undo: 'rebuilt',
  ...over,
})
const scratchpad = (taskId: string, bytes: number, over: Partial<StorageItem> = {}): StorageItem => ({
  id: `scratchpad:${taskId}`,
  category: 'caches',
  label: `Thread ${taskId}`,
  path: `/s/${taskId}`,
  bytes,
  taskId,
  projectName: 'Shop',
  thread: 'done',
  removable: true,
  undo: 'none',
  ...over,
})
const trash: StorageItem = {
  id: 'trash',
  category: 'trash',
  label: 'Ramu’s trash',
  path: '/t',
  bytes: GB,
  removable: true,
  undo: 'none',
}
const all = (items: readonly StorageItem[]) => items.map((item) => item.id)

it('gives a thread one row for its worktree and caches, and counts nothing twice', () => {
  const items = [tree('a', 3 * GB), cache('a', 'node_modules', 2 * GB), cache('a', 'dist', 40 * MB), trash]
  const [safe, gone] = freeGroups(items)
  expect(safe!.rows).toHaveLength(1)
  expect(safe!.rows[0]).toMatchObject({ title: 'Thread a', project: 'Shop', bytes: 3 * GB })
  expect(safe!.bytes).toBe(3 * GB)
  expect(safe!.rows[0]!.items.map((item) => itemName(item, safe!.rows[0]!).title)).toEqual([
    'Worktree',
    'node_modules',
    'dist',
  ])
  expect(gone).toMatchObject({ key: 'gone', bytes: GB })
})

it('counts the caches of an unpushed worktree with the safe things, and only the rest with the worktree', () => {
  const items = [tree('a', 3 * GB, { work: 'unpushed' }), cache('a', 'node_modules', 2 * GB)]
  const groups = freeGroups(items)
  expect(groups.map((group) => [group.key, group.bytes])).toEqual([
    ['safe', 2 * GB],
    ['unsaved', GB],
  ])
  expect(groups.reduce((sum, group) => sum + group.bytes, 0)).toBe(selectedBytes(items, all(items)))
})

it('leaves out what a working thread uses and says how much that is', () => {
  const items = [
    tree('a', 3 * GB, { busy: true, removable: false }),
    cache('a', 'node_modules', 2 * GB, { busy: true }),
    cache('b', 'dist', 10 * MB),
    cache('c', 'empty', 10),
  ]
  expect(freeable(items).map((item) => item.taskId)).toEqual(['b'])
  expect(inUse(items)).toEqual({ threads: 1, bytes: 3 * GB })
})

it('folds the scratchpads of finished threads into one row, and old logs and updates into another', () => {
  const log: StorageItem = { ...trash, id: 'log:a', category: 'logs', label: 'a.log.1', bytes: 5 * MB }
  const groups = freeGroups([
    scratchpad('a', 300 * MB),
    scratchpad('b', 200 * MB, { held: true, goesAt: 5 }),
    log,
    { ...log, id: 'update:x', category: 'updates', label: 'x.zip' },
  ])
  expect(groups.map((group) => group.rows.map((row) => [row.title, row.items.length]))).toEqual([
    [['Old logs and updates', 2]],
    [['Scratchpads of finished threads', 2]],
  ])
})

it('checks a whole group except what may be the only copy, which is still checked by itself', () => {
  const items = [
    scratchpad('old', 100 * MB),
    scratchpad('new', 100 * MB, { held: true, goesAt: 5 }),
    scratchpad('repo', 100 * MB, { held: true, only: { why: 'repository', name: 'plugins' } }),
    scratchpad('key', 100 * MB, { held: true, only: { why: 'key', name: 'gal.key' } }),
    scratchpad('used', 100 * MB, { held: true, usedBy: 'Release notes' }),
    scratchpad('pinned', 100 * MB, { held: true, kept: true }),
    trash,
  ]
  // Only the one past its week starts checked.
  expect(checkedItems(items, NONE)).toEqual(['scratchpad:old'])
  expect(groupCheck(items, checkedItems(items, NONE))).toMatchObject({ state: 'some', left: 4 })
  const choice = toggleGroup(items, NONE, items)
  expect(checkedItems(items, choice).sort()).toEqual(['scratchpad:new', 'scratchpad:old', 'trash'])
  expect(groupCheck(items, checkedItems(items, choice))).toMatchObject({ state: 'all', left: 4 })
  expect(items.map((item) => leftOut(item)?.text ?? null)).toEqual([
    null,
    null,
    'Work only here: {0}',
    'Holds a key: {0}',
    'Used by {0}',
    'Pinned or kept',
    null,
  ])
  const withKey = setChecked(items, choice, ['scratchpad:key'], true)
  expect(checkedItems(items, withKey)).toContain('scratchpad:key')
  expect(groupCheck(items, checkedItems(items, withKey)).left).toBe(3)
  // Pressing it again clears the group, the one checked by itself with it.
  expect(checkedItems(items, toggleGroup(items, withKey, items))).toEqual([])
})

it('never takes an unpushed, uncommitted or unreadable worktree along with its group', () => {
  const items = (['unpushed', 'uncommitted', 'unknown'] as const).map((work) => tree(work, GB, { work }))
  expect(groupCheck(items, [])).toEqual({ state: 'none', takes: [], left: 3 })
  expect(checkedItems(items, toggleGroup(items, NONE, items))).toEqual([])
})

it('checks a worktree’s caches with it, and unchecks it with one of them, since they go together', () => {
  const items = [tree('a', 3 * GB, { work: 'unpushed' }), cache('a', 'node_modules', 2 * GB)]
  const without = setChecked(items, NONE, ['cache:/w/a/node_modules'], false)
  const chosen = setChecked(items, without, ['worktree:a'], true)
  expect(checkedItems(items, chosen).sort()).toEqual(['cache:/w/a/node_modules', 'worktree:a'])
  expect(checkedItems(items, setChecked(items, chosen, ['cache:/w/a/node_modules'], false))).toEqual([])
})

it('counts a thread once and each scratchpad once', () => {
  const items = [tree('a', 3 * GB), cache('a', 'dist', GB), scratchpad('b', GB), scratchpad('c', GB)]
  expect(chosenCount(freeGroups(items), all(items))).toBe(3)
})

it('asks the host with everything risky confirmed and the safe things marked, so those stay if they changed', () => {
  const items = [
    cache('a', 'dist', GB),
    scratchpad('new', GB, { held: true, goesAt: 5 }),
    tree('b', GB, { work: 'unpushed' }),
    trash,
  ]
  expect(freeRequest(items, all(items), true)).toEqual({
    ids: all(items),
    confirmed: ['scratchpad:new', 'worktree:b'],
    safe: ['cache:/w/a/dist'],
    asking: 3,
    unsaved: 1,
    trashed: 0,
  })
  expect(freeRequest(items, all(items), false)).not.toHaveProperty('safe')
})

it('folds rows past the first six, never a single one, and keeps their places as figures change', () => {
  const rows = (count: number) =>
    freeGroups(Array.from({ length: count }, (_, index) => cache(`t${index}`, 'dist', (count - index) * GB)))[0]!.rows
  expect(foldRows(rows(7)).more).toEqual([])
  expect(foldRows(rows(9))).toMatchObject({ shown: { length: 6 }, more: { length: 3 } })
  const order = rows(3).map((row) => row.key)
  const grown = freeGroups([cache('t2', 'dist', 9 * GB), cache('t9', 'dist', 8 * GB), cache('t0', 'dist', GB)])[0]!.rows
  expect(keepRows(order, grown).map((row) => row.key)).toEqual(['thread:t0', 'thread:t2', 'thread:t9'])
})

it('shows a folder a thread left behind however small, says what it holds, and confirms it by name', () => {
  const left: StorageItem = {
    id: 'leftover:/w/shop/old',
    category: 'trash',
    label: 'shop/old',
    path: '/w/shop/old',
    bytes: 3 * MB,
    only: { why: 'files', name: 'notes.md, shots' },
    removable: true,
    undo: 'none',
  }
  expect(freeable([left])).toEqual([left])
  expect(preselected([left])).toEqual([])
  expect(leftOut(left)).toEqual({ text: 'Holds {0}', values: { 0: 'notes.md, shots' } })
  expect(freeGroups([left]).flatMap((group) => group.rows)).toMatchObject([{ title: 'shop/old' }])
  expect(storageItemLine(left)).toBe('shop/old (Folder a thread left behind, 3 MB) — holds notes.md, shots')
  expect(freeRequest([left], [left.id], true)).toMatchObject({ confirmed: [left.id], asking: 1 })
})

const fill = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key]))
const loose = (name: string, bytes: number, over: Partial<StorageItem> = {}): StorageItem => ({
  id: `worktree:/w/${name}`,
  category: 'worktree',
  label: `shop/${name}`,
  path: `/w/${name}`,
  bytes,
  thread: 'none',
  work: 'saved',
  branch: name,
  removable: true,
  undo: 'on-remote',
  ...over,
})

it('lists worktrees of no thread apart, never checked, with their state or why one stays', () => {
  const items = [
    tree('a', GB),
    loose('merged', 3 * GB, { merged: true }),
    loose('pushed', 2 * GB),
    loose('used', GB, { removable: false, blocked: { text: 'A running program uses it' } }),
    loose('dirty', GB, { removable: false, work: 'uncommitted' }),
  ]
  const group = freeGroups(items).find((entry) => entry.key === 'loose')!
  expect(group.rows.map((row) => row.branch)).toEqual(['merged', 'pushed', 'used', 'dirty'])
  expect(items.slice(1, 3).map((item) => looseState(item)?.text)).toEqual(['Merged', 'Pushed'])
  expect(leftOut(items[3]!)?.text).toBe('A running program uses it')
  expect(leftOut(items[4]!)).not.toBeNull()
  expect(preselected(items)).toEqual(['worktree:a'])
  // The group's checkbox takes the two that can go, and the person confirms them.
  const members = group.rows.flatMap((row) => row.items)
  const chosen = checkedItems(freeable(items), toggleGroup(freeable(items), NONE, members))
  expect(chosen.sort()).toEqual(['worktree:/w/merged', 'worktree:/w/pushed', 'worktree:a'])
  expect(freeRequest(freeable(items), chosen, true)).toMatchObject({
    asking: 2,
    confirmed: ['worktree:/w/merged', 'worktree:/w/pushed'],
    safe: ['worktree:a'],
  })
})

it('adds up to what Ramu holds, with what cannot go in named rows', () => {
  const items = [
    tree('done', 4 * GB),
    cache('done', 'node_modules', GB),
    tree('busy', 2 * GB, { thread: 'active', busy: true, removable: false }),
    tree('open', 3 * GB, { thread: 'active', removable: false }),
    cache('open', 'node_modules', GB, { thread: 'active' }),
    loose('used', GB, { removable: false, blocked: { text: 'A running program uses it' } }),
  ]
  const held = 12 * GB
  const rest = staying(items, held)
  expect(rest.map((row) => [row.text, row.bytes / GB])).toEqual([
    ['In use by working threads', 2],
    ['Folders of open threads', 2],
    ['Everything else Ramu keeps', 2],
  ])
  const groups = freeGroups(items).reduce((sum, group) => sum + group.bytes, 0)
  expect(groups + rest.reduce((sum, row) => sum + row.bytes, 0)).toBe(held)
  expect(listed(items)).toHaveLength(4)
})

it('says what is removed from which disk, and "up to" where files are shared', () => {
  const disks = [{ id: 'd', name: 'Drive' }, { id: 's' }]
  const items = [tree('a', 436 * MB, { disk: 'd' }), tree('b', GB, { disk: 's', shares: true })]
  expect(removeText(items, ['worktree:a'], disks, fill)).toBe('Remove 436 MB from Drive')
  expect(removeText(items, ['worktree:a', 'worktree:b'], disks, fill)).toBe(
    'Remove 436 MB from Drive, up to 1.0 GB from the system disk',
  )
  expect(removeText(items, ['worktree:b'], [disks[1]!], fill)).toBe('Remove up to 1.0 GB')
  expect(chosenSize(items, ['worktree:a'], fill)).toBe('436 MB')
  expect(listedDisks(items, [...disks, { id: 'other' }])).toEqual(disks)
  const [group] = freeGroups(items)
  expect(group!.rows.map((row) => rowDisks(row, disks, fill))).toEqual(['System disk', 'Drive'])
  expect(rowDisks(group!.rows[0]!, [disks[1]!], fill)).toBe('')
  expect(freedSummary({ freedBytes: GB, removed: [], skipped: [], upTo: true }, fill)).toBe('Freed up to 1.0 GB')
  const low = { freeBytes: 9 * GB, totalBytes: 466 * GB, safeBytes: GB, safeUpTo: true, critical: false, name: 'Drive' }
  expect(lowDiskDetail(low).map(({ text, values }) => fill(text, values))).toEqual([
    'Drive: 9.0 GB free of 466 GB',
    'Up to 1.0 GB can be freed safely',
  ])
})

it('reads an older host’s one disk, and puts the fullest first with a missing drive last', () => {
  const space = { freeBytes: 14 * GB, totalBytes: 228 * GB }
  const older: StorageSnapshot = {
    disk: space,
    low: true,
    critical: false,
    ramuBytes: 5 * GB,
    totals: { logs: 5 * GB },
    items: [],
    measuredAt: 1,
    measuring: false,
  }
  expect(storageDisks(older)).toEqual([
    { id: '', space, low: true, critical: false, uses: [], ramuBytes: 5 * GB, totals: { logs: 5 * GB } },
  ])
  expect(storageDisks({ ...older, disk: null })).toEqual([])
  const disk = (freeBytes: number | null) => ({
    space: freeBytes === null ? null : { freeBytes, totalBytes: 100 * GB },
  })
  const sorted = [disk(null), disk(50 * GB), disk(4 * GB)].sort(fullestFirst)
  expect(sorted.map((entry) => entry.space?.freeBytes ?? null)).toEqual([4 * GB, 50 * GB, null])
})

it('lists leftover project folders apart, empty ones together and checked, and moves them to the trash', () => {
  const folder = (name: string, extra: Partial<StorageItem> = {}): StorageItem => ({
    id: `unlinked:/r/${name}`,
    category: 'trash',
    label: name,
    path: `/r/${name}`,
    bytes: 0,
    thread: 'none',
    removable: true,
    undo: 'none',
    ...extra,
  })
  const items = [folder('One', { empty: true }), folder('Two', { empty: true }), folder('Review', { bytes: 2 * GB })]
  const [group, ...more] = freeGroups(items)
  expect(more).toEqual([])
  expect(group!.key).toBe('unlinked')
  // A folder's own name is never translated as if it were Ramu's wording.
  expect(group!.rows.map((row) => [row.title, !!row.copy, row.items.length])).toEqual([
    ['Review', false, 1],
    ['Empty folders', true, 2],
  ])
  const none = { unchecked: [], checked: [] }
  const chosen = checkedItems(items, none)
  expect(chosen).toEqual(['unlinked:/r/One', 'unlinked:/r/Two'])
  expect(chosenCount([group!], chosen)).toBe(2)
  const all = items.map((item) => item.id)
  expect(removeText(items, all, [], fill)).toBe('Move to the trash')
  // It can be restored, so nothing asks again; an old host is not told the person confirmed a loss.
  expect(freeRequest(items, all, true)).toMatchObject({ asking: 0, confirmed: [], trashed: 3 })
  expect(chosenSize(items, all, fill)).toBe(chosenSize([], [], fill))
  const removed = items.map(({ id, label, bytes }) => ({ id, label, bytes, undo: 'none' as const }))
  expect(freedSummary({ freedBytes: 0, trashed: 3, removed, skipped: [] }, fill)).toBe(
    'Moved 3 folders to Ramu’s trash',
  )
  // An agent never takes one: it may be the person's own.
  expect(storageFreeDecision({ taskId: 't', related: new Set() }, items[0]!)).toBe('refuse')
})
