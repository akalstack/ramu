import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentService } from '../src/agent'
import { eventWrites } from '../src/agent/eventWrites'
import { openDb, type Db } from '../src/db'
import { fakeQuery } from '../src/providers/fakeAgent'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent } from '@ramu/shared/types'

let tmp: string
let path: string
let db: Db
let other: DatabaseSync

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-event-writes-')))
  path = join(tmp, 'ramu.db')
  db = openDb(path)
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${tmp}');
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);
           INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES ('s', 't', 'codex', '${tmp}', 'idle', 0);`)
  // What another connection (the transcript worker, a restarted service) finds on disk.
  other = new DatabaseSync(path, { readOnly: true })
})
afterEach(() => {
  vi.useRealTimers()
  other.close()
  if (db.isOpen) db.close()
  rmSync(tmp, { recursive: true, force: true })
})

/** Rows these tests write need not be real events: only their text is kept. */
const ev = (value: object) => value as AgentEvent

const saved = () =>
  (
    other.prepare('SELECT seq, rev, event FROM agent_events WHERE session_id = ? ORDER BY seq').all('s') as {
      seq: number
      rev: number
      event: string
    }[]
  ).map((row) => ({ ...row, event: JSON.parse(row.event) as unknown }))

it('numbers each event from its insert and commits the batch after a short hold', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  expect([
    writes.insert('s', ev({ n: 1 })),
    writes.insert('s', ev({ n: 2 })),
    writes.insert('s', ev({ n: 3 })),
  ]).toEqual([1, 2, 3])
  // The service's own connection sees them at once; the disk only after the hold.
  expect(db.prepare('SELECT COUNT(*) AS n FROM agent_events').get()).toEqual({ n: 3 })
  expect(saved()).toEqual([])
  vi.advanceTimersByTime(100)
  expect(saved().map((row) => row.event)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }])
})

it('keeps only the newest update of a row in a batch, and shows it to any other read of events', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  const seq = writes.insert('s', ev({ text: 'a' }))
  writes.commit()
  const before = saved()[0]!.rev
  for (const text of ['ab', 'abc', 'abcd']) writes.update('s', seq, ev({ text }))
  expect(writes.held('s', seq)).toBe('{"text":"abcd"}')
  expect(saved()[0]).toMatchObject({ event: { text: 'a' }, rev: before })
  expect(db.prepare('SELECT event FROM agent_events WHERE seq = ?').get(seq)).toEqual({ event: '{"text":"abcd"}' })
  writes.commit()
  // Written once: one revision past the insert.
  expect(saved()[0]).toEqual({ seq, rev: before + 1, event: { text: 'abcd' } })
})

it('commits a full batch at once, and before a transaction or script of other code', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  for (let n = 0; n < 63; n++) writes.insert('s', ev({}))
  expect(saved()).toHaveLength(0)
  writes.insert('s', ev({}))
  expect(saved()).toHaveLength(64)
  writes.insert('s', ev({}))
  db.exec('BEGIN')
  db.prepare("UPDATE tasks SET title = 'Renamed' WHERE id = 't'").run()
  db.exec('ROLLBACK')
  // Their rollback undid only their own change.
  expect(saved()).toHaveLength(65)
  expect(db.prepare("SELECT title FROM tasks WHERE id = 't'").get()).toEqual({ title: 'T' })
})

it('writes at once inside a transaction other code started, leaving it theirs to commit', () => {
  const writes = eventWrites(db)
  db.exec('BEGIN')
  writes.insert('s', ev({}))
  db.exec('ROLLBACK')
  expect(db.prepare('SELECT COUNT(*) AS n FROM agent_events').get()).toEqual({ n: 0 })
})

it('commits what is held when the database closes', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  const seq = writes.insert('s', ev({ text: 'a' }))
  writes.update('s', seq, ev({ text: 'done' }))
  db.close()
  expect(saved()).toEqual([{ seq, rev: 2, event: { text: 'done' } }])
})

it('commits a turn result as soon as it is recorded, after the events before it, with the numbers clients were sent', async () => {
  const emitted: { kind: string; seq?: number }[] = []
  const svc = new AgentService(db, (_id, event, seq) => emitted.push({ kind: event.kind, seq }), fakeQuery)
  const session = svc.start('t', { cwd: tmp, additionalDirs: [], covers: [tmp] }, 'hello', DEFAULT_AGENT_SETTINGS)
  while (svc.get(session.id).state !== 'idle') await new Promise((resolve) => setTimeout(resolve, 10))
  const record = (event: AgentEvent) =>
    (svc as unknown as { record(id: string, event: AgentEvent): void }).record(session.id, event)
  const onDisk = () =>
    (
      other.prepare('SELECT seq, event FROM agent_events WHERE session_id = ? ORDER BY seq').all(session.id) as {
        seq: number
        event: string
      }[]
    ).map((row) => ({ kind: (JSON.parse(row.event) as AgentEvent).kind, seq: row.seq }))
  const known = onDisk().length
  vi.useFakeTimers()
  emitted.length = 0
  record({ kind: 'tool-use', toolUseId: 'c', name: 'Bash', input: {} } as AgentEvent)
  expect(onDisk()).toHaveLength(known)
  record({ kind: 'result', isError: false, text: 'done' } as AgentEvent)
  expect(onDisk().slice(known)).toEqual(emitted)
  expect(emitted.map((event) => event.kind)).toEqual(['tool-use', 'result'])
  svc.stopAll()
})

it('reads a session beside held updates, without writing them, and titles it from its newest first message', () => {
  vi.useFakeTimers()
  const svc = new AgentService(db, () => {}, fakeQuery)
  const writes = eventWrites(db)
  const first = writes.insert('s', ev({ kind: 'user', text: 'First draft' }))
  const reply = writes.insert('s', ev({ kind: 'text', messageId: 'm', text: 'a' }))
  writes.commit()
  const rev = saved()[1]!.rev
  writes.update('s', first, ev({ kind: 'user', text: 'Fix the login page' }))
  for (const text of ['ab', 'abc']) {
    writes.update('s', reply, ev({ kind: 'text', messageId: 'm', text }))
    // Read once per event by the service's observers: each read used to write every held update.
    expect(svc.get('s').title).toBe('Fix the login page')
  }
  writes.commit()
  // The reply's updates were merged into one write.
  expect(saved()[1]).toMatchObject({ rev: rev + 2, event: { text: 'abc' } })
  svc.stopAll()
})

it('finds a message row beside held updates without writing them, following a replaced message to its new id', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  const first = writes.insert('s', ev({ kind: 'text', messageId: 'a', text: 'Hel' }))
  const second = writes.insert('s', ev({ kind: 'text', messageId: 'b', text: 'Other' }))
  writes.commit()
  const rev = saved()[1]!.rev
  writes.update('s', first, ev({ kind: 'text', messageId: 'a', text: 'Hello' }))
  expect(writes.messageRow('s', ['a'])).toBe(first)
  // Nothing held was written to find it.
  expect(saved()[0]!.rev).toBeLessThan(rev)
  // A held update moved the row to a new id: the new id finds it, the old one no longer does.
  writes.update('s', first, ev({ kind: 'text', messageId: 'c', text: 'Hello again' }))
  expect(writes.messageRow('s', ['c'])).toBe(first)
  expect(writes.messageRow('s', ['a'])).toBeUndefined()
  expect(writes.messageRow('s', ['b'])).toBe(second)
  writes.commit()
  expect(saved()[0]).toMatchObject({ rev: rev + 1, event: { messageId: 'c' } })
})

it('writes a message updated many times in a batch once, while other events look up their rows', async () => {
  const svc = new AgentService(db, () => {}, fakeQuery)
  const session = svc.start('t', { cwd: tmp, additionalDirs: [], covers: [tmp] }, 'hello', DEFAULT_AGENT_SETTINGS)
  while (svc.get(session.id).state !== 'idle') await new Promise((resolve) => setTimeout(resolve, 10))
  const record = (event: AgentEvent) =>
    (svc as unknown as { record(id: string, event: AgentEvent): void }).record(session.id, event)
  const writes = eventWrites(db)
  const content = (n: number) => ({ kind: 'content', messageId: 'image', blocks: [{ type: 'text', text: `v${n}` }] })
  record(ev(content(0)))
  record(ev({ kind: 'tool-use', toolUseId: 'u', name: 'Bash', input: { n: 0 } }))
  writes.commit()
  const revs = () =>
    other
      .prepare('SELECT rev FROM agent_events WHERE session_id = ? ORDER BY rev')
      .all(session.id)
      .map((row) => (row as { rev: number }).rev)
  const before = Math.max(...revs())
  vi.useFakeTimers()
  for (let n = 1; n <= 10; n++) {
    record(ev(content(n)))
    record(ev({ kind: 'tool-use', toolUseId: 'u', name: 'Bash', input: { n } }))
  }
  writes.commit()
  // One write each for the message and the tool: two revisions, not twenty.
  expect(Math.max(...revs())).toBe(before + 2)
  svc.stopAll()
})

it('keeps a thread off screen from writing every streamed update while the host is busy', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  let busy = true
  let shown = false
  writes.offScreen = { busy: () => busy, onScreen: () => shown }
  const seq = writes.insert('s', ev({ text: 'a' }))
  writes.commit()
  const before = saved()[0]!.rev
  writes.update('s', seq, ev({ text: 'ab' }))
  vi.advanceTimersByTime(100)
  // Its readers still see the newest text; the disk waits.
  expect(writes.held('s', seq)).toBe('{"text":"ab"}')
  expect(saved()[0]).toMatchObject({ event: { text: 'a' }, rev: before })
  writes.update('s', seq, ev({ text: 'abc' }))
  vi.advanceTimersByTime(1500)
  // Written once, with the newest text, within the longer hold.
  expect(saved()[0]).toEqual({ seq, rev: before + 1, event: { text: 'abc' } })

  // On someone's screen, or once the host is calm, it is written at the usual pace.
  shown = true
  writes.update('s', seq, ev({ text: 'abcd' }))
  vi.advanceTimersByTime(100)
  expect(saved()[0]!.event).toEqual({ text: 'abcd' })
  shown = false
  busy = false
  writes.update('s', seq, ev({ text: 'abcde' }))
  vi.advanceTimersByTime(100)
  expect(saved()[0]!.event).toEqual({ text: 'abcde' })
})

it('writes kept updates before another transaction, and when the database closes', () => {
  vi.useFakeTimers()
  const writes = eventWrites(db)
  writes.offScreen = { busy: () => true, onScreen: () => false }
  const seq = writes.insert('s', ev({ text: 'a' }))
  writes.commit()
  writes.update('s', seq, ev({ text: 'kept' }))
  writes.commit()
  expect(saved()[0]!.event).toEqual({ text: 'a' })
  db.exec('BEGIN')
  db.exec('ROLLBACK')
  expect(saved()[0]!.event).toEqual({ text: 'kept' })
  writes.update('s', seq, ev({ text: 'closing' }))
  writes.commit()
  db.close()
  expect(saved()[0]!.event).toEqual({ text: 'closing' })
})

it('finds a helper’s card again after its row was removed and its number went to another', () => {
  const writes = eventWrites(db)
  const card = (agentId: string, name: string) => ev({ kind: 'agent', agentId, name })
  writes.insert('s', ev({ kind: 'text', text: 'one' }))
  const seq = writes.insert('s', card('a', 'A'))
  expect(writes.card('s', 'a')).toMatchObject({ seq })
  expect(writes.card('s', 'a')).toMatchObject({ seq })
  db.prepare("DELETE FROM agent_events WHERE session_id = 's' AND seq = ?").run(seq)
  expect(writes.insert('s', card('b', 'B'))).toBe(seq)
  expect(writes.card('s', 'a')).toBeUndefined()
  const again = writes.insert('s', card('a', 'A again'))
  expect(writes.card('s', 'a')).toMatchObject({ seq: again })
  expect(writes.card('s', 'b')).toMatchObject({ seq })
})
