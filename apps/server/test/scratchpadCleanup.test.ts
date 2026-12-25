import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  statfs: async () => ({ bavail: 400_000_000, bsize: 4096, blocks: 500_000_000 }),
}))
import { onlyCopy } from '../src/background/onlyCopy'
import { scratchpadUses } from '../src/background/scratchpadUses'
import { StorageService, type StorageScratchpadThread } from '../src/background/storage'
import { openDb } from '../src/db'
import { Scratchpads } from '../src/workspace/scratchpad'

const DAY = 86_400_000
const NOW = 100 * DAY

let dir: string
let pads: Scratchpads
let threads: Map<string, StorageScratchpadThread>
let uses: Map<string, string>
let worktreeDays: number

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd,
      stdio: 'pipe',
    },
  )

const thread = (
  state: StorageScratchpadThread['state'],
  days: number,
  over: Partial<StorageScratchpadThread> = {},
) => ({
  title: 'Booking page',
  projectId: 'p',
  projectName: 'Shop',
  state,
  busy: false,
  held: false,
  lastActiveAt: NOW - days * DAY,
  ...over,
})

/** A thread's scratchpad with something in it. */
const pad = (id: string, entry: StorageScratchpadThread, file = 'notes.txt', text = 'x'.repeat(9000)) => {
  const path = pads.ensure(id)
  writeFileSync(join(path, file), text)
  threads.set(id, entry)
  return path
}

const service = () =>
  new StorageService(
    {
      userData: join(dir, 'data'),
      worktreesRoot: join(dir, 'worktrees'),
      trashRoot: join(dir, 'trash'),
      otherCaches: () => [],
      threads: () => [],
      releaseWorktrees: async () => false,
      worktreeClaim: async () => 'mine',
      scratchpadRoot: pads.root,
      scratchpadClaim: (id) => pads.claim(id),
      scratchpadThreads: () => threads,
      scratchpadUses: async () => uses,
      removeScratchpad: (id) => pads.remove(id),
      emptyTrash: async () => {},
      limits: () => ({ worktreeDays, cacheHours: 1, appFilesDays: 0, mediaDays: 0 }),
      attachmentsInUse: async () => new Set(),
    },
    undefined,
    () => NOW,
  )

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-pads-')))
  mkdirSync(join(dir, 'data'))
  pads = new Scratchpads(join(dir, 'scratch'), () => 500, 'this copy')
  threads = new Map()
  uses = new Map()
  worktreeDays = 1
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('removes a finished thread’s scratchpad and its mark a week after it was last used, done or archived', async () => {
  const done = pad('done', thread('done', 8))
  const archived = pad('archived', thread('archived', 8))
  const recent = pad('recent', thread('done', 2))
  const open = pad('open', thread('active', 30))
  await service().reclaim()
  expect([done, archived].map((path) => [existsSync(path), existsSync(`${path}.owner`)])).toEqual([
    [false, false],
    [false, false],
  ])
  expect(existsSync(recent)).toBe(true)
  expect(existsSync(open)).toBe(true)
})

it('says when a scratchpad goes by itself, and nothing where it never does', async () => {
  pad('done', thread('done', 2))
  pad('archived', thread('archived', 2))
  pad('pinned', thread('done', 2, { held: true }))
  const goes = async () => {
    const storage = service()
    await storage.measure()
    return Object.fromEntries(storage.items().map((item) => [item.taskId, item.goesAt]))
  }
  expect(await goes()).toEqual({ done: NOW + 5 * DAY, archived: NOW + 5 * DAY, pinned: undefined })
  worktreeDays = 14
  expect((await goes()).done).toBe(NOW + 12 * DAY)
  worktreeDays = 0
  expect(await goes()).toEqual({ done: undefined, archived: NOW + 5 * DAY, pinned: undefined })
})

it('never removes by itself a scratchpad with a key, unpushed work or an open thread using it', async () => {
  const key = pad('key', thread('done', 30), 'gal.key')
  const repo = pad('repo', thread('archived', 30))
  mkdirSync(join(repo, 'plugins'))
  git(join(repo, 'plugins'), 'init', '-q')
  git(join(repo, 'plugins'), 'commit', '-q', '--allow-empty', '-m', 'only here')
  const used = pad('used', thread('done', 30))
  uses.set('used', 'Release notes')
  const storage = service()
  await storage.reclaim()
  for (const path of [key, repo, used]) expect(existsSync(path)).toBe(true)
  const items = Object.fromEntries(storage.items().map((item) => [item.taskId, item]))
  expect(items.key).toMatchObject({ held: true, only: { why: 'key', name: 'gal.key' } })
  expect(items.repo).toMatchObject({ held: true, only: { why: 'repository', name: 'plugins' } })
  expect(items.used).toMatchObject({ held: true, usedBy: 'Release notes' })

  // Asked for without a confirmation it stays, and goes once the person confirmed it.
  const id = 'scratchpad:key'
  expect((await storage.free([id])).skipped[0]?.reason).toContain('only copy')
  expect(existsSync(key)).toBe(true)
  expect((await storage.free([id], [id])).removed.map((entry) => entry.id)).toEqual([id])
  expect(existsSync(key)).toBe(false)
})

it('removes one that finished this week once the person confirmed it', async () => {
  const path = pad('recent', thread('done', 1))
  const storage = service()
  await storage.measure()
  expect((await storage.free(['scratchpad:recent'])).removed).toEqual([])
  expect((await storage.free(['scratchpad:recent'], ['scratchpad:recent'])).removed).toHaveLength(1)
  expect(existsSync(path)).toBe(false)
})

it('tells the only copy of work from a pushed clone, installed packages and public certificates', async () => {
  const at = (name: string) => {
    const path = join(dir, 'look', name)
    mkdirSync(path, { recursive: true })
    return path
  }
  const origin = at('origin')
  git(origin, 'init', '-q', '-b', 'main')
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'first')
  const clean = at('clean')
  git(clean, 'clone', '-q', origin, 'app')
  mkdirSync(join(clean, 'node_modules', 'tls'), { recursive: true })
  writeFileSync(join(clean, 'node_modules', 'tls', 'test.key'), 'k')
  writeFileSync(join(clean, 'ca.pem'), '-----BEGIN CERTIFICATE-----')
  expect(await onlyCopy(clean)).toBeNull()

  // A commit on another branch, a stash and a change each count.
  git(join(clean, 'app'), 'checkout', '-q', '-b', 'idea')
  git(join(clean, 'app'), 'commit', '-q', '--allow-empty', '-m', 'idea')
  git(join(clean, 'app'), 'checkout', '-q', 'main')
  expect(await onlyCopy(clean)).toEqual({ why: 'repository', name: 'app' })

  const secret = at('secret')
  writeFileSync(join(secret, 'site.pem'), '-----BEGIN PRIVATE KEY-----')
  expect(await onlyCopy(secret)).toEqual({ why: 'key', name: 'site.pem' })
  const many = at('many')
  for (const name of ['a', 'b', 'c']) writeFileSync(join(many, name), '')
  expect(await onlyCopy(many, 2)).toEqual({ why: 'unchecked', name: '' })
})

it('finds the scratchpads open threads work in or were handed lately, not their own', async () => {
  const db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  const [own, worked, handed, old] = ['1', '2', '3', '4'].map((n) => `${n.repeat(8)}-0000-4000-8000-000000000000`)
  const columns = (
    db
      .prepare(
        'SELECT name, type, "notnull" AS needed, dflt_value AS fallback FROM pragma_table_info(\'agent_sessions\')',
      )
      .all() as {
      name: string
      type: string
      needed: number
      fallback: string | null
    }[]
  ).filter((column) => column.needed && column.fallback === null)
  const values: Record<string, unknown> = {
    id: 's1',
    task_id: own,
    cwd: `/home/ana/.ramu/scratch/${worked}/repo`,
    provider: 'claude-code',
  }
  const names = [...new Set([...columns.map((column) => column.name), 'id', 'task_id', 'cwd'])]
  db.prepare(`INSERT INTO agent_sessions (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(
    ...names.map((name) => (values[name] ?? (name.endsWith('_at') ? 1 : '{}')) as string),
  )
  const say = (seq: number, days: number, id: string) =>
    db
      .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
      .run(
        's1',
        seq,
        JSON.stringify({ kind: 'user', text: `See ~/.ramu/scratch/${id}/page.png`, at: NOW - days * DAY }),
      )
  say(1, 1, handed!)
  say(2, 1, own!)
  say(3, 20, old!)
  const found = await scratchpadUses(db, '/home/ana/.ramu/scratch', [{ taskId: own!, title: 'Release notes' }], NOW)
  expect([...found]).toEqual([
    [worked, 'Release notes'],
    [handed, 'Release notes'],
  ])
})
