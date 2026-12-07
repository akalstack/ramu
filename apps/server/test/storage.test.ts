import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { StorageService, type StorageHost, type StorageThread } from '../src/background/storage'
import { git } from '../src/workspace/git'

let dir: string, origin: string, root: string, worktrees: string, userData: string, trash: string
let threads: StorageThread[]
let released: { taskId: string; force: boolean }[]
let emptied: number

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
  worktrees: [{ cwd }],
  ...over,
})

const service = () => {
  const host: StorageHost = {
    userData,
    worktreesRoot: worktrees,
    trashRoot: trash,
    otherCaches: [],
    threads: () => threads,
    releaseWorktrees: async (taskId, force) => {
      released.push({ taskId, force })
      const entry = threads.find((item) => item.taskId === taskId)!
      for (const tree of entry.worktrees)
        await git(root, ['worktree', 'remove', ...(force ? ['--force'] : []), '--', tree.cwd])
      threads = threads.filter((item) => item.taskId !== taskId)
      return true
    },
    emptyTrash: async () => {
      emptied++
      rmSync(trash, { recursive: true, force: true })
    },
  }
  return new StorageService(host)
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
