import { afterEach, beforeEach, expect, it } from 'vitest'
import { signedOutLogins, type SignedOutSources } from '../src/background/signedOutLogins'
import { openDb, type Db } from '../src/db'

const REFUSED = 'Not logged in · Please run /login'
let db: Db
let sources: SignedOutSources
let clock: number
let failures: Record<string, { text: string; at: number }>
beforeEach(() => {
  db = openDb(':memory:')
  clock = 1_000_000
  failures = {}
  sources = {
    db,
    session: (taskId) => ({
      id: `s-${taskId}`,
      provider: 'claude-code',
      settings: { provider: 'claude-code', accountId: 'work', autoFallback: true } as never,
    }),
    failure: (sessionId) => failures[sessionId] ?? null,
    changedAt: () => 0,
    signedOut: () => new Set(),
    signedIn: () => new Set(),
    preferences: () =>
      ({
        providerBinaries: { 'claude-code': { binary: '', accounts: [{ id: 'work' }], accountOrder: ['work'] } },
        fallback: { switchAt: 90, autoResume: true },
      }) as never,
    now: () => (clock += 60_000),
  }
})
afterEach(() => db.close())

const failed = (id: string, text = REFUSED, at = 100) => {
  db.exec('PRAGMA foreign_keys = OFF')
  db.prepare(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'p', ?, 'current', 'failed', 1)",
  ).run(id, id)
  failures[`s-${id}`] = { text, at }
}

it('names a refused login once, with every thread that stopped on it', () => {
  failed('a')
  failed('b')
  failed('c', 'The provider is overloaded')
  failed('d', 'fetch failed: ENOTFOUND api.example.com')
  expect(signedOutLogins(sources)()).toEqual([
    { kind: 'provider', provider: 'claude-code', accountId: 'work', threads: ['a', 'b'] },
  ])
})

it('leaves it out once it was signed in, worked again, or its threads are done', () => {
  failed('a')
  const read = signedOutLogins(sources)
  sources.changedAt = () => 200
  expect(read()).toEqual([])
  // Seen signed out by a check of its own, a change noticed later is that sign-out and not a sign-in.
  sources.signedOut = () => new Set(['claude-code:work'])
  expect(read()).toHaveLength(1)
  sources.signedOut = () => new Set()
  sources.changedAt = () => 0
  expect(read()).toHaveLength(1)
  db.prepare(
    "INSERT INTO turn_costs (session_id, seq, at, provider, model, account_id, output, running_total) VALUES ('x', 1, 150, 'claude-code', 'm', 'work', 9, 0)",
  ).run()
  expect(read()).toEqual([])
  db.exec('DELETE FROM turn_costs')
  db.exec('UPDATE tasks SET done_at = 5')
  expect(read()).toEqual([])
})

it('says nothing while another login or a model to fall back to can go on', () => {
  failed('a')
  const read = signedOutLogins(sources)
  sources.signedIn = () => new Set(['codex:default'])
  expect(read()).toEqual([])
  sources.signedIn = () => new Set(['claude-code:default'])
  expect(read()).toEqual([])
})
it('says nothing about a login or provider that is turned off', () => {
  failed('a')
  sources.preferences = () =>
    ({ providerBinaries: { 'claude-code': { binary: '', enabled: false } }, fallback: {} }) as never
  expect(signedOutLogins(sources)()).toEqual([])
})
