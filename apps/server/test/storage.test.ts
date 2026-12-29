import { preselected } from '@ramu/shared/storage'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The disk is read as roomy, so what reclaim frees does not depend on how full the machine running the tests is.
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  statfs: async () => ({ bavail: 400_000_000, bsize: 4096, blocks: 500_000_000 }),
}))
import { Disks, type Mount } from '../src/background/disks'
import { StorageService, type StorageHost, type StorageThread } from '../src/background/storage'
import { git } from '../src/workspace/git'

let dir: string, origin: string, root: string, worktrees: string, userData: string, trash: string
let threads: StorageThread[]
let released: { taskId: string; force: boolean }[]
let emptied: number
let limits: ReturnType<StorageHost['limits']>
let shown: string[]

const commit = async (cwd: string, file: string, text: string) => {
  writeFileSync(join(cwd, file), text)
  await git(cwd, ['add', '-A'])
  await git(cwd, ['commit', '-q', '-m', file])
}

const thread = (taskId: string, cwd: string, over: Partial<StorageThread> = {}): StorageThread => ({
  taskId,
  title: taskId,
  projectId: 'p',
  projectName: 'Shop',
  archived: true,
  done: false,
  busy: false,
  shared: false,
  lastActiveAt: 0,
  pinned: false,
  kept: false,
  worktrees: [{ cwd }],
  ...over,
})

const service = (now?: () => number, over: Partial<StorageHost> = {}) => {
  const host: StorageHost = {
    userData,
    worktreesRoot: worktrees,
    trashRoot: trash,
    otherCaches: () => [],
    threads: () => threads,
    releaseWorktrees: async (taskId, force) => {
      released.push({ taskId, force })
      const entry = threads.find((item) => item.taskId === taskId)!
      for (const tree of entry.worktrees)
        await git(root, ['worktree', 'remove', ...(force ? ['--force'] : []), '--', tree.cwd])
      threads = threads.filter((item) => item.taskId !== taskId)
      return true
    },
    worktreeClaim: async () => 'mine',
    scratchpadClaim: () => 'unknown',
    emptyTrash: async () => {
      emptied++
      rmSync(trash, { recursive: true, force: true })
    },
    limits: () => limits,
    attachmentsInUse: async () => new Set(shown),
    foldersInUse: async () => new Set(),
    ...over,
  }
  return new StorageService(host, undefined, now)
}

const addTree = async (name: string) => {
  const cwd = join(worktrees, 'shop', name, 'shop')
  mkdirSync(join(worktrees, 'shop', name), { recursive: true })
  await git(root, ['worktree', 'add', '-q', '-b', name, cwd])
  return cwd
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-storage-'))
  origin = join(dir, 'origin.git')
  root = join(dir, 'shop')
  worktrees = join(dir, 'worktrees')
  userData = join(dir, 'data')
  trash = join(dir, 'Ramu', '.trash')
  threads = []
  released = []
  emptied = 0
  limits = { worktreeDays: 1, cacheHours: 1, appFilesDays: 0, mediaDays: 0 }
  shown = []
  mkdirSync(userData, { recursive: true })
  await git(dir, ['init', '-q', '--bare', '-b', 'main', origin])
  await git(dir, ['clone', '-q', origin, root])
  for (const [key, value] of [
    ['user.email', 'ana@example.com'],
    ['user.name', 'Ana'],
    ['commit.gpgsign', 'false'],
  ])
    await git(root, ['config', key!, value!])
  await git(root, ['checkout', '-q', '-b', 'main'])
  await commit(root, '.gitignore', 'node_modules/\ndist/\n.env\n')
  await git(root, ['push', '-q', '-u', 'origin', 'main'])
  await git(root, ['remote', 'set-head', 'origin', 'main'])
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('measures worktrees, their caches, logs and old updates, and preselects only what loses no work', async () => {
  const saved = await addTree('saved')
  mkdirSync(join(saved, 'node_modules', 'left-pad'), { recursive: true })
  writeFileSync(join(saved, 'node_modules', 'left-pad', 'index.js'), 'x'.repeat(64 * 1024))
  writeFileSync(join(saved, '.env'), 'SECRET=1\n')
  const unpushed = await addTree('unpushed')
  await commit(unpushed, 'booking.md', 'not on the remote\n')
  const open = await addTree('open')
  threads = [thread('saved', saved), thread('unpushed', unpushed), thread('open', open, { archived: false })]
  writeFileSync(join(userData, 'background.log'), 'now\n')
  writeFileSync(join(userData, 'background.log.1'), 'old\n')
  mkdirSync(join(userData, 'app-updates'))
  writeFileSync(join(userData, 'app-updates', 'Ramu-1.zip'), 'old update')
  writeFileSync(join(userData, 'app-updates', 'Ramu-2.zip'), 'staged update')
  writeFileSync(join(userData, 'app-updates', 'ready.json'), JSON.stringify({ release: { assetName: 'Ramu-2.zip' } }))
  const storage = service()
  await storage.measure()
  const snapshot = await storage.snapshot()
  const ids = snapshot.items.map((item) => item.id)
  expect(ids).toContain('worktree:saved')
  expect(ids).toContain(`cache:${join(saved, 'node_modules')}`)
  expect(ids.some((id) => id.includes('.env'))).toBe(false)
  expect(ids).toContain('log:background.log.1')
  expect(ids).not.toContain('log:background.log')
  expect(ids).toContain('update:Ramu-1.zip')
  expect(ids).not.toContain('update:Ramu-2.zip')
  expect(storage.item('worktree:unpushed')).toMatchObject({ work: 'unpushed', thread: 'archived', removable: true })
  expect(storage.item('worktree:open')).toMatchObject({ thread: 'landed', removable: true, work: 'saved' })
  expect(snapshot.disk?.totalBytes).toBeGreaterThan(0)
  expect(snapshot.totals.worktree).toBeGreaterThan(0)
})

it('removes saved worktrees, but one with unpushed work only once confirmed, keeping its commits in Git', async () => {
  const saved = await addTree('saved')
  const unpushed = await addTree('unpushed')
  await commit(unpushed, 'booking.md', 'not on the remote\n')
  writeFileSync(join(unpushed, 'draft.md'), 'not committed\n')
  threads = [thread('saved', saved), thread('unpushed', unpushed)]
  const storage = service()
  await storage.measure()

  const first = await storage.free(['worktree:saved', 'worktree:unpushed'])
  expect(first.removed.map((entry) => entry.id)).toEqual(['worktree:saved'])
  expect(first.skipped.map((entry) => entry.id)).toEqual(['worktree:unpushed'])
  expect(existsSync(saved)).toBe(false)
  expect(existsSync(unpushed)).toBe(true)
  await storage.settled()

  const second = await storage.free(['worktree:unpushed'], ['worktree:unpushed'])
  expect(second.removed).toHaveLength(1)
  const kept = second.removed[0]!.keptAt!
  expect(kept).toMatch(/^refs\/ramu\/kept\/unpushed-/)
  expect(existsSync(unpushed)).toBe(false)
  expect(released).toEqual([
    { taskId: 'saved', force: false },
    { taskId: 'unpushed', force: true },
  ])
  // The uncommitted file and the unpushed commit are both in the kept commit.
  const files = await git(root, ['ls-tree', '-r', '--name-only', kept])
  expect(files).toContain('draft.md')
  expect(files).toContain('booking.md')
})

it('never removes an open thread’s worktree, a busy thread’s cache or anything outside Ramu’s folders', async () => {
  const open = await addTree('open')
  await commit(open, 'wip.md', 'local\n')
  const busy = await addTree('busy')
  mkdirSync(join(busy, 'dist'), { recursive: true })
  writeFileSync(join(busy, 'dist', 'app.js'), 'built')
  threads = [thread('open', open, { archived: false }), thread('busy', busy, { busy: true })]
  const storage = service()
  await storage.measure()
  expect(storage.item('worktree:open')?.removable).toBe(false)
  const result = await storage.free(['worktree:open', 'worktree:busy', '/etc', '../../etc'])
  expect(result.removed).toEqual([])
  expect(existsSync(open)).toBe(true)
  expect(existsSync(busy)).toBe(true)
  // A cache of a busy thread is removable when asked for, but never checked for the person.
  expect(storage.item(`cache:${join(busy, 'dist')}`)?.busy).toBe(true)
})

it('removes a build cache only while Git still ignores it, and empties the trash on request', async () => {
  const saved = await addTree('saved')
  mkdirSync(join(saved, 'dist'), { recursive: true })
  writeFileSync(join(saved, 'dist', 'app.js'), 'built')
  mkdirSync(join(trash, '2026-12-01'), { recursive: true })
  writeFileSync(join(trash, '2026-12-01', 'old.txt'), 'old')
  threads = [thread('saved', saved, { archived: false, done: true })]
  const storage = service()
  await storage.measure()
  // The project starts tracking dist: it is no longer a cache.
  await commit(root, '.gitignore', 'node_modules/\n')
  await git(saved, ['merge', '-q', 'main'])
  const result = await storage.free([`cache:${join(saved, 'dist')}`, 'trash'])
  expect(result.skipped.map((entry) => entry.reason)).toEqual(['Git no longer ignores it.'])
  expect(existsSync(join(saved, 'dist', 'app.js'))).toBe(true)
  expect(emptied).toBe(1)
})

it('frees finished threads by itself: caches after an hour, saved worktrees after a day, never unsaved work', async () => {
  const HOUR = 3_600_000
  const now = 10 * 24 * HOUR
  const withCache = async (name: string) => {
    const cwd = await addTree(name)
    mkdirSync(join(cwd, 'node_modules', 'left-pad'), { recursive: true })
    writeFileSync(join(cwd, 'node_modules', 'left-pad', 'index.js'), 'x'.repeat(1024))
    return cwd
  }
  const landed = await withCache('landed')
  const doneHour = await withCache('done-hour')
  const unpushed = await withCache('unpushed')
  await commit(unpushed, 'booking.md', 'not on the remote\n')
  writeFileSync(join(unpushed, 'draft.md'), 'not committed\n')
  const fresh = await withCache('fresh')
  const pinned = await withCache('pinned')
  const kept = await withCache('kept')
  const open = await withCache('open')
  await commit(open, 'wip.md', 'local\n')
  const busy = await withCache('busy')
  threads = [
    thread('landed', landed, { archived: false, lastActiveAt: now - 2 * 24 * HOUR }),
    thread('done-hour', doneHour, { archived: false, done: true, lastActiveAt: now - 2 * HOUR }),
    thread('unpushed', unpushed, { lastActiveAt: now - 30 * 24 * HOUR }),
    thread('fresh', fresh, { archived: false, done: true, lastActiveAt: now - 10 * 60_000 }),
    thread('pinned', pinned, { pinned: true, lastActiveAt: now - 30 * 24 * HOUR }),
    thread('kept', kept, { kept: true, lastActiveAt: now - 30 * 24 * HOUR }),
    thread('open', open, { archived: false, lastActiveAt: now - 30 * 24 * HOUR }),
    thread('busy', busy, { busy: true, lastActiveAt: now - 30 * 24 * HOUR }),
  ]
  const storage = service(() => now)
  const result = await storage.reclaim()
  expect(result?.removed.map((entry) => entry.id).sort()).toEqual(
    ['worktree:landed', `cache:${join(doneHour, 'node_modules')}`, `cache:${join(unpushed, 'node_modules')}`].sort(),
  )
  // A landed thread's worktree went whole; a done one an hour ago keeps its worktree and loses only its caches.
  expect(existsSync(landed)).toBe(false)
  expect(existsSync(join(doneHour, 'node_modules'))).toBe(false)
  expect(existsSync(doneHour)).toBe(true)
  // Unsaved work stays where it is, with nothing kept aside: only its rebuildable caches went.
  expect(existsSync(join(unpushed, 'draft.md'))).toBe(true)
  expect(await git(root, ['for-each-ref', 'refs/ramu/kept'])).toBe('')
  for (const cwd of [fresh, pinned, kept, open, busy])
    expect(existsSync(join(cwd, 'node_modules', 'left-pad'))).toBe(true)
  expect(released).toEqual([{ taskId: 'landed', force: false }])
})

it('never offers or frees the worktree of a thread whose pull request is open, even one marked done', async () => {
  const cwd = await addTree('open-pr')
  threads = [thread('open-pr', cwd, { archived: false, done: true, pullRequestOpen: true, lastActiveAt: 0 })]
  const storage = service(() => 30 * 24 * 3_600_000)
  await storage.measure()
  expect(storage.item('worktree:open-pr')?.thread).toBe('active')
  const result = await storage.free(['worktree:open-pr'])
  expect(result.removed).toEqual([])
  expect(result.skipped).toHaveLength(1)
  expect(existsSync(cwd)).toBe(true)
  expect(released).toEqual([])
})

it('deletes old media, app files and earlier runtimes only past the age the person chose', async () => {
  const DAY = 86_400_000
  const now = Date.now() + 100 * DAY
  const attachment = (id: string, file: string) => {
    mkdirSync(join(userData, 'attachments', id), { recursive: true })
    writeFileSync(join(userData, 'attachments', id, file), 'bytes')
    return join(userData, 'attachments', id)
  }
  const old = attachment('old', 'content.png')
  const inUse = attachment('in-use', 'content.png')
  const document = attachment('document', 'content.pdf')
  const video = attachment('video', 'content.mp4')
  shown = ['in-use']
  const runtimes = ['a', 'b'].map((name) => join(userData, 'background-runtimes', name))
  for (const path of runtimes) {
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, 'app'), 'x')
  }
  utimesSync(runtimes[0]!, new Date(0), new Date(0))
  writeFileSync(join(userData, 'background.log.1'), 'old')
  const storage = service(() => now)
  // Never: nothing goes by itself, and media is not even offered.
  await storage.reclaim()
  expect(storage.item('old:screenshots')).toBeNull()
  for (const path of [old, video, ...runtimes, join(userData, 'background.log.1')]) expect(existsSync(path)).toBe(true)
  await storage.settled()

  limits = { ...limits, appFilesDays: 30, mediaDays: 30 }
  await storage.reclaim()
  expect([old, video, runtimes[0]!, join(userData, 'background.log.1')].filter((path) => existsSync(path))).toEqual([])
  // What a thread still shows, other files and the newest runtime stay.
  expect([inUse, document, runtimes[1]!].every((path) => existsSync(path))).toBe(true)
})

it('shows what a finished thread left beside its worktree, and removes it only when the person confirms', async () => {
  const week = 7 * 86_400_000
  const now = Date.now() + 2 * week
  const folder = join(worktrees, 'shop', 'left')
  mkdirSync(join(folder, 'shots'), { recursive: true })
  writeFileSync(join(folder, 'shots', 'a.png'), 'picture')
  writeFileSync(join(folder, 'notes.md'), 'notes')
  // A clone with work that is nowhere else says so instead of naming its files.
  const clone = join(worktrees, 'shop', 'cloned', 'copy')
  mkdirSync(join(worktrees, 'shop', 'cloned'), { recursive: true })
  await git(dir, ['clone', '-q', origin, clone])
  await git(clone, ['config', 'user.email', 'ana@example.com'])
  await git(clone, ['config', 'user.name', 'Ana'])
  await commit(clone, 'only-here.md', 'x')
  const open = join(worktrees, 'shop', 'open')
  mkdirSync(open)
  writeFileSync(join(open, 'draft.md'), 'draft')
  threads = [thread('open', join(open, 'shop'), { archived: false })]
  const withTree = await addTree('tree')
  writeFileSync(join(worktrees, 'shop', 'tree', 'beside.md'), 'x')

  expect(await service().measure()).toBeUndefined()
  const early = service()
  await early.measure()
  expect(early.items().filter((item) => item.id.startsWith('leftover:'))).toEqual([])

  const storage = service(() => now)
  await storage.measure()
  const left = storage.items().filter((item) => item.id.startsWith('leftover:'))
  expect(left.map((item) => [item.label, item.only]).sort()).toEqual([
    ['shop/cloned', { why: 'repository', name: 'copy' }],
    ['shop/left', { why: 'files', name: 'notes.md, shots' }],
  ])
  const id = `leftover:${folder}`
  await storage.reclaim()
  expect((await storage.free([id])).skipped[0]?.reason).toBe('It holds files; confirm to remove it.')
  expect(existsSync(folder)).toBe(true)
  expect((await storage.free([id], [id])).removed.map((item) => item.id)).toEqual([id])
  expect(existsSync(folder)).toBe(false)
  expect(emptied).toBe(0)
  expect(existsSync(withTree)).toBe(true)
})

it('offers folders no project is linked to, only empty ones checked, and counts nothing as freed', async () => {
  const ramu = join(dir, 'Ramu')
  const folders = [
    { path: join(ramu, 'Empty'), name: 'Empty', empty: true },
    { path: join(ramu, 'Files'), name: 'Files', empty: false },
    { path: join(ramu, 'Busy'), name: 'Busy', empty: false },
  ]
  for (const { path } of folders) mkdirSync(path, { recursive: true })
  writeFileSync(join(ramu, 'Files', 'a.bin'), 'x'.repeat(64 * 1024))
  const moved: unknown[] = []
  const storage = service(undefined, {
    unlinkedFolders: async () => folders,
    trashUnlinked: async (chosen) => {
      moved.push(chosen)
      return new Map([[join(ramu, 'Busy'), 'A running program uses it.']])
    },
  })
  await storage.measure()
  const listed = storage.items().filter((item) => item.id.startsWith('unlinked:'))
  expect(preselected(listed)).toEqual([`unlinked:${join(ramu, 'Empty')}`])
  await storage.reclaim()
  expect(moved).toEqual([])
  const result = await storage.free(listed.map((item) => item.id))
  expect(moved).toHaveLength(1)
  expect(result).toMatchObject({ freedBytes: 0, trashed: 2, skipped: [{ reason: 'A running program uses it.' }] })
  expect(emptied).toBe(0)
})

it('checks each item again before removing it, so figures minutes old remove nothing that changed since', async () => {
  const tree = async (name: string) => {
    const cwd = await addTree(name)
    mkdirSync(join(cwd, 'dist'), { recursive: true })
    writeFileSync(join(cwd, 'dist', 'app.js'), 'built')
    return cwd
  }
  const names = ['busy', 'pinned', 'reopened', 'dirty', 'ahead', 'quiet']
  const cwds: Record<string, string> = {}
  for (const name of names) cwds[name] = await tree(name)
  threads = names.map((name) => thread(name, cwds[name]!, name === 'ahead' ? { archived: false } : {}))
  const storage = service()
  await storage.measure()
  const snapshot = await storage.snapshot()
  expect(snapshot.checksOnFree).toBe(true)
  expect(storage.item('worktree:ahead')?.thread).toBe('landed')

  // Everything below happens after the person's list was made.
  const change = (name: string, over: Partial<StorageThread>) =>
    (threads = threads.map((entry) => (entry.taskId === name ? { ...entry, ...over } : entry)))
  change('busy', { busy: true })
  change('pinned', { pinned: true })
  change('reopened', { archived: false })
  writeFileSync(join(cwds.dirty!, 'draft.md'), 'not committed\n')
  await commit(cwds.ahead!, 'next.md', 'not on the remote\n')
  await git(cwds.reopened!, ['checkout', '-q', '-b', 'more'])
  await commit(cwds.reopened!, 'more.md', 'pushed, not merged\n')
  await git(cwds.reopened!, ['push', '-q', 'origin', 'more'])

  const cache = (name: string) => `cache:${join(cwds[name]!, 'dist')}`
  const ids = [
    'worktree:busy',
    cache('busy'),
    'worktree:pinned',
    cache('pinned'),
    'worktree:reopened',
    'worktree:dirty',
    'worktree:ahead',
    cache('quiet'),
  ]
  const result = await storage.free(ids, [], ids)
  expect(result.removed.map((entry) => entry.id)).toEqual([cache('quiet')])
  expect(result.skipped).toHaveLength(ids.length - 1)
  expect(result.freedBytes).toBe(result.removed[0]!.bytes)
  for (const name of names.filter((name) => name !== 'quiet')) expect(existsSync(join(cwds[name]!, 'dist'))).toBe(true)
  expect(released).toEqual([])

  // Gone since the list was made: nothing is counted as freed for it.
  await storage.settled()
  rmSync(join(cwds.ahead!, 'dist'), { recursive: true })
  expect((await storage.free([cache('ahead')], [], [cache('ahead')])).freedBytes).toBe(0)
})

const GB = 1024 ** 3
/** This test's folder as the host's own disk, with `drive` and `share` in it as disks of their own. */
const twoDisks = (free: { own: number; drive: number }, more: Mount[] = []) => {
  const real = realpathSync(dir)
  return new Disks({
    platform: 'darwin',
    systemName: async () => 'Mac',
    answerMs: 20,
    mounts: async () => [
      { path: '/', id: 'own', network: false },
      { path: join(real, 'data'), id: 'own', network: false },
      { path: join(real, 'drive'), id: 'drive', network: false },
      ...more,
    ],
    space: async (path) =>
      path === join(real, 'drive')
        ? { freeBytes: free.drive, totalBytes: 466 * GB }
        : path === join(real, 'share')
          ? new Promise(() => {})
          : { freeBytes: free.own, totalBytes: 228 * GB },
  })
}

const treeOn = async (name: string, on = join(realpathSync(dir), 'drive', '.ramu', 'worktrees')) => {
  const cwd = join(on, 'shop', name, 'shop')
  mkdirSync(join(on, 'shop', name), { recursive: true })
  await git(root, ['worktree', 'add', '-q', '-b', name, cwd])
  return cwd
}
const built = (cwd: string, kb: number) => {
  mkdirSync(join(cwd, 'dist'), { recursive: true })
  writeFileSync(join(cwd, 'dist', 'app.js'), 'x'.repeat(kb * 1024))
}

it('shows each disk once with what Ramu holds there, the fullest first, and the old fields for one of them', async () => {
  const here = await addTree('here')
  built(here, 64)
  const there = await treeOn('there')
  built(there, 256)
  threads = [thread('here', here), thread('there', there)]
  const drive = join(realpathSync(dir), 'drive')
  const storage = service(undefined, {
    disks: twoDisks({ own: 100 * GB, drive: 18 * GB }),
    worktreeRoots: () => [worktrees, join(drive, '.ramu', 'worktrees')],
    // Two folders of one disk, a third on the system's own, and a drive that is not plugged in.
    repositories: () => [join(drive, 'code'), root, '/Volumes/Ramu test drive that is not here/shop'],
  })
  await storage.measure()
  const snapshot = await storage.snapshot()
  expect(snapshot.disks!.map(({ id, name, low, space }) => [id, name, low, !!space])).toEqual([
    ['drive', 'drive', true, true],
    ['own', 'Mac', false, true],
    ['missing:/Volumes/Ramu test drive that is not here', 'Ramu test drive that is not here', false, false],
  ])
  const [onDrive, own] = snapshot.disks!
  expect(onDrive!.uses).toEqual(['worktrees', 'repositories'])
  expect(own!.uses).toEqual(['data', 'worktrees', 'repositories'])
  expect(onDrive!.totals['build-cache']).toBeGreaterThan(own!.totals['build-cache']!)
  expect(storage.item('worktree:there')?.disk).toBe('drive')
  expect(storage.item('worktree:here')?.disk).toBe('own')
  // What an app from before the list shows is one disk, and all of it that disk's.
  expect(snapshot).toMatchObject({ disk: own!.space, low: false, ramuBytes: own!.ramuBytes, totals: own!.totals })
})

it('has figures that add up to what Ramu holds on a disk', async () => {
  const done = await addTree('done')
  built(done, 64)
  const loose = await addTree('loose')
  built(loose, 32)
  mkdirSync(join(worktrees, 'shop', 'done', 'notes'))
  writeFileSync(join(worktrees, 'shop', 'done', 'notes', 'plan.md'), 'x'.repeat(40_000))
  writeFileSync(join(userData, 'background.log'), 'x'.repeat(9000))
  threads = [thread('done', done)]
  const storage = service(undefined, { disks: twoDisks({ own: 100 * GB, drive: 100 * GB }) })
  await storage.measure()
  const [own] = (await storage.snapshot()).disks!
  const items = storage.items()
  const outside = items.filter((item) => item.category !== 'build-cache').reduce((sum, item) => sum + item.bytes, 0)
  expect(items.find((item) => item.id === `beside:${worktrees}`)?.bytes).toBeGreaterThan(0)
  expect(own!.ramuBytes).toBe(outside + 9000)
  expect(Object.values(own!.totals).reduce((sum, bytes) => sum + bytes, 0)).toBe(own!.ramuBytes)
})

it('frees only the disk that is low, and names it', async () => {
  const here = await addTree('here')
  built(here, 64)
  const there = await treeOn('there')
  built(there, 64)
  // Open for longer than a day: their caches go only while their own disk is low.
  threads = [thread('here', here, { archived: false }), thread('there', there, { archived: false })]
  for (const cwd of [here, there]) await commit(cwd, 'wip.md', 'local\n')
  const drive = join(realpathSync(dir), 'drive', '.ramu', 'worktrees')
  const storage = service(() => 100 * 86_400_000, {
    disks: twoDisks({ own: 100 * GB, drive: 9 * GB }),
    worktreeRoots: () => [worktrees, drive],
  })
  await storage.measure()
  expect(storage.lowDisk()).toMatchObject({ name: 'drive', freeBytes: 9 * GB })
  await storage.reclaim()
  expect(existsSync(join(there, 'dist'))).toBe(false)
  expect(existsSync(join(here, 'dist'))).toBe(true)
  await storage.settled()
})

it('lists worktrees of no thread with their branch and why one stays, and removes only a chosen one', async () => {
  const pushed = await addTree('pushed')
  await commit(pushed, 'menu.md', 'on the remote\n')
  await git(pushed, ['push', '-q', '-u', 'origin', 'pushed'])
  const merged = await addTree('merged')
  const unpushed = await addTree('unpushed')
  await commit(unpushed, 'wip.md', 'local\n')
  const dirty = await addTree('dirty')
  writeFileSync(join(dirty, 'draft.md'), 'not committed\n')
  const running = await addTree('running')
  const told = await addTree('told')
  const storage = service(undefined, {
    worktreeClaim: async () => 'unknown',
    foldersInUse: async () => new Set([running]),
    worktreeUses: async () => new Map([[told, 'Review the booking page']]),
  })
  await storage.measure()
  const item = (cwd: string) => storage.item(`worktree:${cwd}`)
  expect(item(pushed)).toMatchObject({ thread: 'none', branch: 'pushed', work: 'saved', removable: true })
  expect(item(pushed)?.merged).toBeUndefined()
  expect(item(merged)).toMatchObject({ branch: 'merged', merged: true, work: 'saved', removable: true })
  expect(item(unpushed)).toMatchObject({ work: 'unpushed', removable: false })
  expect(item(dirty)).toMatchObject({ work: 'uncommitted', removable: false })
  expect(item(running)).toMatchObject({ removable: false, blocked: { text: 'A running program uses it' } })
  expect(item(told)?.blocked).toEqual({ text: 'Used by {0}', values: { 0: 'Review the booking page' } })

  await storage.reclaim()
  expect([pushed, merged, unpushed, dirty, running, told].every(existsSync)).toBe(true)
  const ids = [pushed, merged, dirty, running].map((cwd) => `worktree:${cwd}`)
  expect((await storage.free(ids)).removed).toEqual([])
  const freed = await storage.free(ids, ids)
  expect(freed.removed.map(({ id }) => id)).toEqual(ids.slice(0, 2))
  expect([existsSync(pushed), existsSync(merged), existsSync(dirty), existsSync(running)]).toEqual([
    false,
    false,
    true,
    true,
  ])
  await storage.settled()
})

it('looks again before it removes a worktree of no thread, which a program may have started to use', async () => {
  const cwd = await addTree('left')
  const used = new Set<string>()
  const storage = service(undefined, { worktreeClaim: async () => 'unknown', foldersInUse: async () => used })
  await storage.measure()
  used.add(cwd)
  const id = `worktree:${cwd}`
  expect((await storage.free([id], [id])).skipped).toMatchObject([{ reason: 'A running program uses it.' }])
  expect(existsSync(cwd)).toBe(true)
  await storage.settled()
})

it('counts a worktree an agent made to the thread it made it for, and removes it once that is finished', async () => {
  const cwd = await addTree('extra')
  let state: 'active' | 'archived' = 'active'
  const storage = service(() => 100 * 86_400_000, {
    worktreeClaim: async () => 'unknown',
    worktreeMakers: async (folders) => new Map(folders.map(({ path }) => [path, 'maker'])),
    scratchpadThreads: () =>
      new Map([
        [
          'maker',
          {
            title: 'Plan the menu',
            projectId: 'p',
            projectName: 'Shop',
            state,
            busy: false,
            held: false,
            lastActiveAt: 0,
          },
        ],
      ]),
  })
  await storage.measure()
  expect(storage.item(`worktree:${cwd}`)).toMatchObject({ label: 'Plan the menu', taskId: 'maker', removable: false })
  state = 'archived'
  await storage.measure()
  expect(storage.item(`worktree:${cwd}`)).toMatchObject({ thread: 'archived', removable: true })
  await storage.reclaim()
  expect(existsSync(cwd)).toBe(false)
  await storage.settled()
})

it('shows a drive that does not answer as not connected and leaves what is on it alone', async () => {
  const share = join(realpathSync(dir), 'share')
  mkdirSync(share)
  const cwd = await treeOn('far', join(share, 'worktrees'))
  threads = [thread('far', cwd)]
  const storage = service(undefined, {
    disks: twoDisks({ own: 100 * GB, drive: 100 * GB }, [{ path: share, id: 'nas', network: true }]),
    worktreeRoots: () => [worktrees, join(share, 'worktrees')],
  })
  await storage.measure()
  const { disks, items } = await storage.snapshot()
  expect(disks!.find(({ id }) => id === 'nas')).toMatchObject({ name: 'share', space: null, low: false })
  expect(items.filter((item) => item.path.startsWith(share))).toEqual([])
  expect(existsSync(cwd)).toBe(true)
})
