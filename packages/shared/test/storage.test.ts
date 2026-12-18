import { expect, it } from 'vitest'
import { briefRows, buildNeedsYou, briefRowLook } from '../src/needsYou'
import {
  buildCacheDirs,
  checkedItems,
  freeCandidates,
  groupByUndo,
  isCriticalDisk,
  isLowDisk,
  isSafeToFree,
  lowDiskDetail,
  needsConfirmation,
  parseDu,
  preselected,
  reclaimable,
  scratchpadItemName,
  selectedBytes,
  storageBreakdown,
  storageFreeDecision,
  type StorageItem,
} from '../src/storage'

const GB = 1024 ** 3

const worktree = (over: Partial<StorageItem> = {}): StorageItem => ({
  id: `worktree:${over.taskId ?? 't1'}`,
  category: 'worktree',
  label: 'Fix the login',
  path: '/home/me/.ramu/worktrees/app/fix-login',
  bytes: 2 * GB,
  taskId: 't1',
  thread: 'archived',
  work: 'saved',
  removable: true,
  undo: 'on-remote',
  ...over,
})

const cache = (over: Partial<StorageItem> = {}): StorageItem => ({
  id: 'cache:/home/me/.ramu/worktrees/app/fix-login/repo/node_modules',
  category: 'build-cache',
  label: 'Fix the login · repo/node_modules',
  path: '/home/me/.ramu/worktrees/app/fix-login/repo/node_modules',
  bytes: GB,
  taskId: 't1',
  thread: 'archived',
  removable: true,
  undo: 'rebuilt',
  ...over,
})

it('calls a disk low under a tenth up to 20 GB, or under 5 GB, and critical under 3 GB', () => {
  expect(isLowDisk({ freeBytes: 17 * GB, totalBytes: 460 * GB })).toBe(true)
  expect(isLowDisk({ freeBytes: 100 * GB, totalBytes: 2000 * GB })).toBe(false)
  expect(isLowDisk({ freeBytes: 4 * GB, totalBytes: 2000 * GB })).toBe(true)
  expect(isLowDisk(null)).toBe(false)
  expect(isCriticalDisk({ freeBytes: 17 * GB, totalBytes: 460 * GB })).toBe(false)
  expect(isCriticalDisk({ freeBytes: 2 * GB, totalBytes: 460 * GB })).toBe(true)
  expect(isCriticalDisk({ freeBytes: 9 * GB, totalBytes: 2000 * GB })).toBe(true)
})

it('never preselects a worktree with unpushed or uncommitted work, whatever its thread', () => {
  const items = [
    worktree({ id: 'a', taskId: 'a' }),
    worktree({ id: 'b', taskId: 'b', work: 'unpushed' }),
    worktree({ id: 'c', taskId: 'c', work: 'uncommitted', thread: 'done' }),
    worktree({ id: 'd', taskId: 'd', work: 'unknown', thread: 'landed' }),
  ]
  expect(preselected(items)).toEqual(['a'])
  expect(items.filter(isSafeToFree).map((item) => item.id)).toEqual(['a'])
  expect(needsConfirmation(items, ['a', 'b', 'c', 'd']).map((item) => item.id)).toEqual(['b', 'c', 'd'])
})

it('preselects finished worktrees, caches, old updates and logs, but not open threads, busy ones or the trash', () => {
  const items: StorageItem[] = [
    worktree({ id: 'open', thread: 'active', removable: false }),
    worktree({ id: 'landed', thread: 'landed' }),
    cache({ id: 'busy', busy: true }),
    cache({ id: 'cache' }),
    {
      id: 'update',
      category: 'updates',
      label: 'Ramu.zip',
      path: '/u',
      bytes: GB,
      removable: true,
      undo: 'downloaded',
    },
    { id: 'log', category: 'logs', label: 'background.log.1', path: '/l', bytes: 1, removable: true, undo: 'none' },
    { id: 'trash', category: 'trash', label: 'Trash', path: '/t', bytes: GB, removable: true, undo: 'none' },
    { id: 'shots', category: 'screenshots', label: 'Shots', path: '/s', bytes: GB, removable: false, undo: 'none' },
  ]
  expect(preselected(items)).toEqual(['landed', 'cache', 'update', 'log'])
  expect(freeCandidates(items).map((item) => item.id)).not.toContain('shots')
  expect(freeCandidates(items).map((item) => item.id)).toContain('trash')
})

it('counts a cache inside a chosen worktree once', () => {
  const items = [worktree(), cache()]
  expect(selectedBytes(items, [items[0]!.id, items[1]!.id])).toBe(2 * GB)
  expect(selectedBytes(items, [items[1]!.id])).toBe(GB)
})

it('groups Free up space by what removing does, in undo order, the unsaved group marked', () => {
  const items: StorageItem[] = [
    { id: 'trash', category: 'trash', label: 'Trash', path: '/t', bytes: GB, removable: true, undo: 'none' },
    worktree({ id: 'kept', taskId: 'kept', work: 'unpushed', undo: 'kept-in-git' }),
    cache({ id: 'small', bytes: 1 }),
    cache({ id: 'big', path: '/elsewhere/node_modules', bytes: 3 * GB }),
    worktree({ id: 'open', thread: 'active', removable: false }),
  ]
  const groups = groupByUndo(items)
  expect(groups.map((group) => group.undo)).toEqual(['rebuilt', 'kept-in-git', 'none'])
  expect(groups[0]!.items.map((item) => item.id)).toEqual(['big', 'small'])
  expect(groups[0]!.bytes).toBe(3 * GB + 1)
  expect(groups.map((group) => group.unsaved)).toEqual([false, true, false])
  expect(groups.flatMap((group) => group.items).map((item) => item.id)).not.toContain('open')
})

it('lets a thread free safe items of the threads it started and asks for the rest', () => {
  const caller = { taskId: 'own', related: new Set(['t1']) }
  expect(storageFreeDecision(caller, worktree())).toBe('allow')
  expect(storageFreeDecision(caller, worktree({ taskId: 'other' }))).toBe('ask')
  expect(storageFreeDecision(caller, worktree({ work: 'unpushed' }))).toBe('ask')
  expect(
    storageFreeDecision(caller, {
      id: 'trash',
      category: 'trash',
      label: 'Trash',
      path: '/t',
      bytes: 1,
      removable: true,
      undo: 'none',
    }),
  ).toBe('ask')
  expect(storageFreeDecision(caller, worktree({ removable: false }))).toBe('refuse')
})

it('lets a thread free its own build caches without asking', () => {
  const caller = { taskId: 't1', related: new Set<string>() }
  expect(storageFreeDecision(caller, cache())).toBe('allow')
  expect(storageFreeDecision(caller, cache({ taskId: 't2' }))).toBe('ask')
  expect(storageFreeDecision(caller, worktree())).toBe('ask')
})

it('finds ignored cache folders and never ignored files such as .env', () => {
  const listing = [
    'node_modules/',
    'apps/web/node_modules/',
    'apps/web/dist/',
    '.env',
    'notes/',
    'node_modules/x/.cache/',
    '../out/',
    '',
  ].join('\0')
  expect(buildCacheDirs(listing)).toEqual(['apps/web/dist', 'apps/web/node_modules', 'node_modules'])
})

it('reads du output in kilobytes', () => {
  expect(parseDu('12\t/a b\nnoise\n3\t/c\n')).toEqual(
    new Map([
      ['/a b', 12 * 1024],
      ['/c', 3 * 1024],
    ]),
  )
})

it('raises one low-disk row per host in Needs you, as bad once critical', () => {
  const low = { freeBytes: 2 * GB, totalBytes: 460 * GB, safeBytes: 3 * GB, critical: true }
  const model = buildNeedsYou({ chats: [], lowDisk: [{ computerId: 'a', low }], online: () => true, now: 0 })
  expect(model.needsYou).toBe(1)
  const rows = briefRows(model)
  expect(rows.map((row) => row.kind)).toEqual(['low-disk'])
  expect(briefRowLook(rows[0]!)).toEqual({ mark: 'disk', tone: 'bad' })
  expect(lowDiskDetail(low).map((line) => line.text)).toEqual(['{0} free of {1}', '{0} can be freed safely'])
})

it('reclaims finished threads’ caches after an hour and saved worktrees after a day, open ones only when low', () => {
  const HOUR = 3_600_000
  const now = 100 * HOUR
  const at = (hoursAgo: number, held = false) => ({ lastActiveAt: now - hoursAgo * HOUR, held })
  const limits = { worktreeDays: 1, cacheHours: 1, appFilesDays: 0, mediaDays: 0 }
  const tree = (taskId: string, over: Partial<StorageItem> = {}) =>
    worktree({ taskId, path: `/w/${taskId}`, ...over, id: `worktree:${taskId}` })
  const cacheOf = (taskId: string, over: Partial<StorageItem> = {}) =>
    cache({ taskId, path: `/w/${taskId}/node_modules`, id: `cache:${taskId}`, ...over })
  const items = [
    tree('done', { thread: 'done' }),
    cacheOf('done', { thread: 'done' }),
    tree('unsaved', { work: 'uncommitted' }),
    cacheOf('unsaved'),
    tree('recent', { thread: 'landed' }),
    cacheOf('recent', { thread: 'landed' }),
    tree('open', { thread: 'active', removable: false }),
    cacheOf('open', { thread: 'active' }),
    cacheOf('pinned'),
    cacheOf('busy', { busy: true }),
    cache({ id: 'cache:/w/left/dist', path: '/w/left/dist', taskId: undefined, thread: 'none' }),
  ]
  const threads = new Map([
    ['done', at(30)],
    ['unsaved', at(30)],
    ['recent', at(2)],
    ['open', at(30)],
    ['pinned', at(30, true)],
    ['busy', at(30)],
  ])
  // The done thread's worktree takes its cache with it; unsaved work keeps its worktree, losing only the cache.
  expect(reclaimable(items, threads, false, now, limits)).toEqual(['worktree:done', 'cache:unsaved', 'cache:recent'])
  expect(reclaimable(items, threads, true, now, limits)).toEqual([
    'worktree:done',
    'cache:unsaved',
    'cache:recent',
    'cache:open',
    'cache:/w/left/dist',
  ])
  // Within the hour nothing of a finished thread goes, and a thread gone from the list keeps everything.
  expect(reclaimable(items, new Map([['done', at(0.5)]]), true, now, limits)).toEqual(['cache:/w/left/dist'])
  // Never removes nothing of that kind, low disk or not; a longer wait is kept to.
  const never = { ...limits, worktreeDays: 0, cacheHours: 0 }
  expect(reclaimable(items, threads, true, now, never)).toEqual([])
  expect(reclaimable(items, threads, false, now, { ...limits, worktreeDays: 7, cacheHours: 48 })).toEqual([])
  // Old files go only when an age is set and they are past it, and held items never.
  const file = (id: string, category: 'updates' | 'logs' | 'screenshots', over: Partial<StorageItem> = {}) =>
    cache({ id, category, path: `/d/${id}`, taskId: undefined, thread: undefined, ...over })
  const files = [
    file('old-update', 'updates', { modifiedAt: now - 8 * 24 * HOUR }),
    file('new-log', 'logs', { modifiedAt: now - HOUR }),
    file('old-shots', 'screenshots'),
    file('held', 'updates', { modifiedAt: 0, held: true }),
  ]
  expect(reclaimable(files, threads, true, now, limits)).toEqual([])
  expect(reclaimable(files, threads, false, now, { ...limits, appFilesDays: 7, mediaDays: 30 })).toEqual([
    'old-update',
    'old-shots',
  ])
})

it('keeps the checked items in step with a fresh measurement, on top of what the person changed', () => {
  const choice = { unchecked: ['b'], checked: ['risky'] }
  const before = [
    worktree({ id: 'a', taskId: 'a' }),
    worktree({ id: 'b', taskId: 'b' }),
    worktree({ id: 'risky', taskId: 'risky', work: 'unpushed' }),
  ]
  expect(checkedItems(before, choice)).toEqual(['a', 'risky'])
  // A thread finished and its worktree became safe; another worktree is gone.
  const after = [worktree({ id: 'b', taskId: 'b' }), worktree({ id: 'new', taskId: 'new' })]
  expect(checkedItems(after, choice)).toEqual(['new'])
  expect(checkedItems(after, { unchecked: [], checked: [] })).toEqual(['b', 'new'])
})

const scratchpad = (over: Partial<StorageItem> = {}): StorageItem => ({
  id: `scratchpad:${over.taskId ?? 't1'}`,
  category: 'caches',
  label: 'Merge the reports',
  path: '/home/me/.ramu/scratch/t1',
  bytes: 50 * 1024 ** 2,
  taskId: 't1',
  thread: 'archived',
  removable: true,
  undo: 'none',
  ...over,
})

it('frees a scratchpad of a deleted thread, and of an archived or done one a week after it was last active', () => {
  const limits = { worktreeDays: 1, cacheHours: 1, appFilesDays: 0, mediaDays: 0 }
  const now = 30 * 24 * 3_600_000
  const threads = new Map([
    ['t1', { lastActiveAt: now - 8 * 24 * 3_600_000, held: false }],
    ['t2', { lastActiveAt: now - 8 * 24 * 3_600_000, held: false }],
    ['t3', { lastActiveAt: now - 2 * 24 * 3_600_000, held: false }],
    ['t4', { lastActiveAt: 0, held: true }],
  ])
  const items = [
    scratchpad(),
    scratchpad({ taskId: 't2', id: 'scratchpad:t2', thread: 'done' }),
    scratchpad({ taskId: 't3', id: 'scratchpad:t3', thread: 'done' }),
    scratchpad({ taskId: 't4', id: 'scratchpad:t4' }),
    scratchpad({ taskId: undefined, id: 'scratchpad:gone', thread: 'none' }),
    scratchpad({ taskId: 't5', id: 'scratchpad:t5', thread: 'active', removable: false }),
    { ...scratchpad(), id: 'other:Cache', thread: undefined, taskId: undefined, removable: false },
  ]
  expect(reclaimable(items, threads, false, now, limits).sort()).toEqual([
    'scratchpad:gone',
    'scratchpad:t1',
    'scratchpad:t2',
  ])
  // t3 finished two days ago: its screenshots wait out the week.
  expect(reclaimable(items, threads, false, now, { ...limits, worktreeDays: 0 }).sort()).toEqual([
    'scratchpad:gone',
    'scratchpad:t1',
  ])
  expect(isSafeToFree(scratchpad())).toBe(true)
  expect(isSafeToFree(scratchpad({ thread: 'active' }))).toBe(false)
})

it('shows scratchpads apart from the other caches that count them, and names each by its thread', () => {
  expect(storageBreakdown({ totals: { worktree: 4 * GB, caches: 3 * GB }, scratchpadBytes: 2 * GB })).toEqual([
    { key: 'worktree', label: 'Worktrees', bytes: 4 * GB },
    { key: 'scratchpads', label: 'Scratchpads', bytes: 2 * GB },
    { key: 'caches', label: 'Other Ramu caches', bytes: GB },
  ])
  // A host from before scratchpads reports none.
  expect(storageBreakdown({ totals: { caches: GB } })).toEqual([
    { key: 'caches', label: 'Other Ramu caches', bytes: GB },
  ])
  expect(scratchpadItemName(scratchpad())).toEqual({ text: 'Scratchpad · {0}', values: { 0: 'Merge the reports' } })
  expect(scratchpadItemName(scratchpad({ thread: 'none', label: 'Scratchpad of a deleted thread' }))).toEqual({
    text: 'Scratchpad of a deleted thread',
    values: {},
  })
  expect(scratchpadItemName(worktree())).toBeNull()
})
