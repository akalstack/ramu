import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openDb, type Db } from '../src/db'
import {
  foldersInUse,
  names,
  parseWorkingFolders,
  worktreeMakers,
  worktreeUses,
} from '../src/background/worktreeOwners'

const DAY = 86_400_000
let db: Db
beforeEach(() => {
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
})
afterEach(() => db.close())

const session = (id: string, taskId: string, cwd: string, events: object[]) => {
  db.prepare(
    "INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, 'codex', ?, 'idle', 0)",
  ).run(id, taskId, cwd)
  const add = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  events.forEach((event, index) => add.run(id, index + 1, JSON.stringify(event)))
}

it('tells which thread made a worktree from where its agent worked or the command it ran then', async () => {
  session('s1', 'maker', '/code/shop', [
    { kind: 'user', at: 1000 },
    { kind: 'tool', at: 2000, input: 'git worktree add /w/shop/booking -b booking' },
  ])
  session('s2', 'worker', '/w/shop/menu', [{ kind: 'user', at: 1000 }])
  session('s3', 'later', '/code/shop', [
    { kind: 'user', at: 90 * DAY, text: 'git worktree add /w/shop/old was run long ago' },
  ])
  const folders = [
    { path: '/w/shop/booking', madeAt: 2000 },
    { path: '/w/shop/menu', madeAt: 1500 },
    { path: '/w/shop/old', madeAt: 3000 },
  ]
  const known = new Map<string, string | null>()
  const found = await worktreeMakers(db, folders, known)
  expect([...found]).toEqual([
    ['/w/shop/booking', 'maker'],
    ['/w/shop/menu', 'worker'],
  ])
  // Kept, so no transcript is read again for them.
  db.exec('DELETE FROM agent_events')
  expect([...(await worktreeMakers(db, folders, known))]).toEqual([...found])
})

it('names the open thread that works in a folder or was told of it in the last week', async () => {
  const now = 100 * DAY
  session('s1', 'open', '/code/shop', [
    { kind: 'user', at: now - DAY, text: 'Look at /w/shop/booking please' },
    { kind: 'user', at: now - 30 * DAY, text: 'and /w/shop/old' },
  ])
  const threads = [{ taskId: 'open', title: 'Review the booking page' }]
  const uses = await worktreeUses(db, ['/w/shop/booking', '/w/shop/old', '/w/shop/book'], threads, now)
  expect([...uses]).toEqual([['/w/shop/booking', 'Review the booking page']])
})

it('takes a folder by its whole name', () => {
  expect(names('cd /w/shop/pay-2', '/w/shop/pay')).toBe(false)
  expect(names('cd /w/shop/pay-2 && cd /w/shop/pay/src', '/w/shop/pay')).toBe(true)
  expect(parseWorkingFolders('p12\nfcwd\nn/w/shop\np13\nn/\n')).toEqual(['/w/shop', '/'])
})

it.skipIf(process.platform === 'win32')(
  'finds the folder a running program works in, and not the one beside it',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-in-use-'))
    const [used, free] = [join(dir, 'used'), join(dir, 'free')]
    mkdirSync(used)
    mkdirSync(free)
    const program = spawn('sleep', ['30'], { cwd: used })
    try {
      await new Promise((resolve) => program.once('spawn', resolve))
      expect([...((await foldersInUse([used, free])) ?? [])]).toEqual([used])
    } finally {
      program.kill()
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
