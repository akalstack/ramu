import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { build } from 'vite'
import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { bodiesOf, bodiesPathOf } from '../src/agent/eventBodies'
import { eventWrites } from '../src/agent/eventWrites'
import { INSERT_EVENT_SQL } from '../src/agent/eventRevision'
import { ReadPool } from '../src/agent/readPool'
import { SessionStore } from '../src/agent/sessionStore'
import { readTranscript } from '../src/agent/transcriptQueries'

let script: string
let built: string
let dir: string
let path: string
let db: Db
let store: SessionStore
const pools: ReadPool[] = []

beforeAll(async () => {
  // The read worker as it ships, so its reads of saved bodies are the real ones.
  built = mkdtempSync(join(tmpdir(), 'ramu-bodies-worker-'))
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      ssr: resolve(__dirname, '../src/agent/readWorker.ts'),
      target: 'node24',
      outDir: built,
      rollupOptions: { output: { format: 'es', entryFileNames: 'worker.mjs' } },
    },
    ssr: { noExternal: [/^@ramu\//] },
  })
  script = join(built, 'worker.mjs')
}, 60_000)
afterAll(() => rmSync(built, { recursive: true, force: true }))

const open = () => {
  db = openDb(path)
  store = new SessionStore({ onEvent: () => {} }, db)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-bodies-'))
  path = join(dir, 'ramu.db')
  open()
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
  for (const id of ['s', 'archive'])
    db.prepare(
      'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) VALUES (?,?,?,?,?,?,?,?)',
    ).run(id, 't', 'claude-code', dir, '[]', 'idle', 0, JSON.stringify(DEFAULT_AGENT_SETTINGS))
})
afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(pools.splice(0).map((pool) => pool.close()))
  if (db.isOpen) db.close()
  rmSync(dir, { recursive: true, force: true })
})

const output = (label: string, lines = 4_000) =>
  ({
    kind: 'tool-result',
    toolUseId: `call-${label}`,
    summary: `ran ${label}`,
    isError: false,
    at: 1,
    content: [
      { type: 'text', text: Array.from({ length: lines }, (_, n) => `${label} line ${n} of the build log`).join('\n') },
      { type: 'image', mimeType: 'image/png', data: 'iVBOR'.repeat(20_000) },
    ],
  }) as AgentEvent
const user = { kind: 'user', text: 'Run the build' } as AgentEvent

/** A row as the profile keeps it, without reading its body. */
const stored = (sessionId: string, seq: number) =>
  (
    eventWrites(db).read('SELECT event FROM agent_events WHERE session_id = ? AND seq = ?').get(sessionId, seq) as {
      event: string
    }
  ).event
/** What another connection (a read worker, the host after a restart) finds committed. */
const onDisk = () => {
  const other = new DatabaseSync(path, { readOnly: true })
  const rows = other.prepare("SELECT seq, event FROM agent_events WHERE session_id = 's' ORDER BY seq").all() as {
    seq: number
    event: string
  }[]
  other.close()
  return rows
}
const savedBodies = () => {
  if (!existsSync(bodiesPathOf(path))) return []
  const bodies = new DatabaseSync(bodiesPathOf(path), { readOnly: true })
  const rows = bodies.prepare('SELECT nonce, session_id AS sessionId, seq FROM event_bodies ORDER BY seq').all() as {
    nonce: string
    sessionId: string
    seq: number
  }[]
  bodies.close()
  return rows
}
const until = async (done: () => boolean) => {
  const started = Date.now()
  while (!done()) {
    if (Date.now() - started > 5_000) throw new Error('Timed out.')
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
}
const settled = () => until(() => bodiesOf(db)!.settled)

it('keeps a large tool event as a short form that every query of the events still reads', () => {
  const writes = eventWrites(db)
  writes.insert('s', user)
  const seq = writes.insert('s', output('build'))
  const row = stored('s', seq)
  expect(row.startsWith('{"ramuBody":"')).toBe(true)
  expect(row.length).toBeLessThan(10_000)
  // The fields the indexes, triggers and queries read are all there.
  expect(
    db
      .prepare(
        "SELECT json_extract(event, '$.kind') AS kind, json_extract(event, '$.toolUseId') AS call, json_extract(event, '$.content[1].type') AS type FROM agent_events WHERE session_id = 's' AND json_extract(event, '$.kind') = 'tool-result'",
      )
      .get(),
  ).toEqual({ kind: 'tool-result', call: 'call-build', type: 'image' })
  // A small event stays whole in its row.
  expect(stored('s', 1)).toBe(JSON.stringify(user))
})

it('gives the whole event to every reader at once, before its body is saved and after', async () => {
  const writes = eventWrites(db)
  writes.insert('s', user)
  const big = output('build')
  writes.insert('s', big)
  const reads = () => ({
    events: store.events('s'),
    kind: store.eventsOfKind('s', 'tool-result'),
    latest: store.latestEvent('s', 'tool-result'),
    changes: store.changes('s', 0, 0).events.map((row) => row.event),
    tail: store.tail('s').events.map((row) => row.event),
    work: readTranscript(db, { kind: 'work', sessionId: 's', from: 1, to: 2 }).events.map((row) => row.event),
    later: readTranscript(db, { kind: 'events', sessionId: 's', later: true }).events.map((row) => row.event),
  })
  const expected = {
    events: [user, big],
    kind: [big],
    latest: big,
    changes: [user, big],
    tail: [user, big],
    work: [user, big],
    // Clients that read large output when they open it get exactly the reference they got before.
    later: [user, withoutToolPictures('s', 2, big)],
  }
  expect(bodiesOf(db)!.settled).toBe(false)
  expect(reads()).toEqual(expected)
  await settled()
  writes.commit()
  expect(reads()).toEqual(expected)
  // The read workers read the saved bodies too.
  const pool = new ReadPool(path, { script })
  pools.push(pool)
  store.reads = pool
  const aside = await store.readAside({ kind: 'changes', sessionId: 's', cursor: 0, knownLastSeq: 0 })
  expect(aside.read.events.map((row) => row.event)).toEqual([user, big])
  expect(await pool.run({ kind: 'transcript', job: { kind: 'events', sessionId: 's' } })).toMatchObject({
    events: [{ event: user }, { event: big }],
  })
  // And a tail counts it by its whole size, not its short form's.
  expect(store.tail('s', 10, 50_000).events.map((row) => row.seq)).toEqual([2])
})

it('commits a row only once its body is saved, so no other connection finds one without it', async () => {
  // A commit gives up waiting after BODY_WAIT_MS, which a slow machine can spend starting the thread that saves.
  // With the date held still, only the body being saved can let the row through.
  vi.useFakeTimers({ toFake: ['Date'] })
  const writes = eventWrites(db)
  const seq = writes.insert('s', output('build'))
  while (!onDisk().length) await new Promise((resolve) => setTimeout(resolve, 2))
  const nonce = JSON.parse(onDisk()[0]!.event).ramuBody as string
  expect(savedBodies()).toEqual([{ nonce, sessionId: 's', seq }])
})

it('reads on the host a row whose body a read worker cannot find yet', async () => {
  const writes = eventWrites(db)
  const big = output('build')
  // The timer that sends the body to be saved never fires, so a slow read worker cannot lose the race to the save.
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  writes.insert('s', big)
  // Committed at once, as for a turn's result, before the body is saved.
  writes.commit()
  vi.useRealTimers()
  const pool = new ReadPool(path, { script })
  pools.push(pool)
  store.reads = pool
  await expect(pool.run({ kind: 'transcript', job: { kind: 'events', sessionId: 's' } })).rejects.toThrow(
    'still being saved',
  )
  const { read } = await store.readAside({ kind: 'changes', sessionId: 's', cursor: 0, knownLastSeq: 0 })
  expect(read.events.map((row) => row.event)).toEqual([big])
})

it('saves only the newest of a row’s updates, and saves what is held when the profile closes', () => {
  const writes = eventWrites(db)
  const seq = writes.insert('s', output('first'))
  writes.update('s', seq, output('second'))
  const last = output('third', 5_000)
  writes.update('s', seq, last)
  db.close()
  expect(savedBodies()).toMatchObject([{ sessionId: 's', seq }])
  open()
  expect(store.events('s')).toEqual([last])
})

it('keeps bodies apart only for a profile on disk', () => {
  const memory = openDb(':memory:')
  memory.exec(`INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'no-project', 'T', 'current', 'idle', 0);
               INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES ('s', 't', 'codex', '/', 'idle', 0);`)
  const big = output('build')
  eventWrites(memory).insert('s', big)
  expect(memory.prepare('SELECT event FROM agent_events').get()).toEqual({ event: JSON.stringify(big) })
  memory.close()
})

it('reads a large row an earlier version kept whole', () => {
  const big = output('build')
  db.prepare(INSERT_EVENT_SQL).run('s', 's', 's', JSON.stringify(big))
  expect(store.events('s')).toEqual([big])
})

it('moves bodies with a cleared conversation, and forgets those of deleted rows', async () => {
  const writes = eventWrites(db)
  const kept = output('kept')
  writes.insert('s', kept)
  await settled()
  writes.commit()
  // As `clearInto` moves a conversation, after which the thread numbers its rows from 1 again.
  db.prepare("UPDATE agent_events SET session_id = 'archive' WHERE session_id = 's'").run()
  bodiesOf(db)!.move('s', 'archive')
  const next = output('next')
  writes.insert('s', next)
  await settled()
  writes.commit()
  expect(store.events('archive')).toEqual([kept])
  expect(store.events('s')).toEqual([next])
  // As a rewind or a deleted thread removes rows.
  db.prepare("DELETE FROM agent_events WHERE session_id = 'archive'").run()
  bodiesOf(db)!.drop('archive')
  db.close()
  expect(savedBodies().map((row) => row.sessionId)).toEqual(['s'])
})
