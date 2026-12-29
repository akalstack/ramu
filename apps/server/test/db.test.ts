import { TRIM_MARKER_TITLE } from '@ramu/shared/chat/messageJump'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { bodiesPathOf } from '../src/agent/eventBodies'
import { openDb } from '../src/db'

const dirs: string[] = []
const profile = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-db-'))
  dirs.push(dir)
  return join(dir, 'ramu.db')
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const versionOf = (path: string) => {
  const db = new DatabaseSync(path)
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  db.close()
  return user_version
}

it('creates the 2.0 schema once and reopens it with its data', () => {
  const path = profile()
  const first = openDb(path)
  expect(first.prepare("SELECT id FROM projects WHERE id = 'no-project'").get()).toBeDefined()
  first.exec("INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0)")
  first.close()
  expect(versionOf(path)).toBe(2032)
  const second = openDb(path)
  expect(second.prepare('SELECT COUNT(*) AS n FROM projects').get()).toEqual({ n: 2 })
  expect(second.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })
  second.close()
})

it('upgrades a 2.0 profile in place, running each later migration once and in order', () => {
  const path = profile()
  const db = openDb(path, [])
  db.exec("INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0)")
  db.close()
  const ran: string[] = []
  const migrations = [
    (db: DatabaseSync) => {
      ran.push('first')
      db.exec("ALTER TABLE projects ADD COLUMN colour TEXT NOT NULL DEFAULT 'violet'")
    },
    (db: DatabaseSync) => {
      ran.push('second')
      db.exec("UPDATE projects SET colour = 'blue' WHERE id = 'p'")
    },
  ]
  const upgraded = openDb(path, migrations)
  expect(ran).toEqual(['first', 'second'])
  expect(upgraded.prepare("SELECT name, colour FROM projects WHERE id = 'p'").get()).toEqual({
    name: 'Project',
    colour: 'blue',
  })
  upgraded.close()
  expect(versionOf(path)).toBe(2002)
  openDb(path, migrations).close()
  expect(ran).toEqual(['first', 'second'])
})

it('gives a 2.0 profile the table for other hosts’ thread checkpoints, as a new profile has it', () => {
  const path = profile()
  openDb(path, []).close()
  // A profile 2.0.0-alpha.1 wrote, from before the table.
  const old = new DatabaseSync(path)
  old.exec('DROP TABLE thread_checkpoints')
  old.close()
  const db = openDb(path)
  const columns = (target: DatabaseSync) =>
    target.prepare("SELECT name FROM pragma_table_info('thread_checkpoints') ORDER BY cid").all()
  const fresh = openDb(':memory:')
  expect(columns(db)).toEqual(columns(fresh))
  expect(columns(db)).not.toEqual([])
  fresh.close()
  db.close()
})

it('leaves a profile as it was when a migration fails', () => {
  const path = profile()
  openDb(path, []).close()
  const failing = [
    (db: DatabaseSync) => db.exec('CREATE TABLE half_done (id INTEGER)'),
    () => {
      throw new Error('migration failed')
    },
  ]
  expect(() => openDb(path, failing)).toThrow('migration failed')
  expect(versionOf(path)).toBe(2000)
  const db = new DatabaseSync(path)
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'half_done'").get()).toBeUndefined()
  db.close()
})

it('refuses a profile written by a newer Ramu without changing it', () => {
  const path = profile()
  openDb(path).close()
  const newer = versionOf(path) + 1
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE kept (id INTEGER); PRAGMA user_version = ${newer};`)
  db.close()
  expect(() => openDb(path)).toThrow(/newer Ramu/)
  expect(versionOf(path)).toBe(newer)
  const again = new DatabaseSync(path)
  expect(again.prepare("SELECT name FROM sqlite_master WHERE name = 'kept'").get()).toBeDefined()
  again.close()
})

it('lists reviews newest first without sorting their data into a temporary file', () => {
  const db = openDb(profile())
  for (const query of [
    'SELECT r.id, s.summary FROM change_reviews r LEFT JOIN change_review_summaries s ON s.id = r.id ORDER BY r.created_at DESC, r.rowid DESC LIMIT -1',
    "SELECT r.id, s.summary FROM change_reviews r LEFT JOIN change_review_summaries s ON s.id = r.id WHERE r.state='ready' ORDER BY r.created_at DESC, r.rowid DESC LIMIT 200",
    'SELECT r.id, s.summary FROM change_reviews r LEFT JOIN change_review_summaries s ON s.id = r.id WHERE r.session_id=? ORDER BY r.created_at DESC, r.rowid DESC LIMIT -1',
  ]) {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${query}`).all() as { detail: string }[]
    expect(plan.map((step) => step.detail).join('\n')).not.toMatch(/TEMP B-TREE/)
  }
  db.close()
})

it('gives each kept artifact its own folder once, with its current version as a commit', () => {
  const path = profile()
  const before = openDb(path, [])
  const reference = (version: number) =>
    JSON.stringify({ id: 'a', version, title: 'Tracker', changes: `v${version}`, libraries: { react: '19.3.0' } })
  before.exec(
    "INSERT INTO artifacts (id, data, current_version, created_at, changed_at) VALUES ('a', '{}', 2, 0, 0), ('b', '{}', 1, 0, 0)",
  )
  const insert = before.prepare(
    'INSERT INTO artifact_versions (artifact_id, version, reference, html, files) VALUES (?, ?, ?, ?, ?)',
  )
  insert.run('a', 1, reference(1), '<p>Old</p>', null)
  insert.run('a', 2, reference(2), '<p>Built</p>', JSON.stringify([{ path: 'index.html', content: '<p>New</p>' }]))
  insert.run('b', 1, reference(1), '<p>Single</p>', null)
  before.close()

  const db = openDb(path)
  const artifacts = join(path, '..', 'artifacts')
  expect(readFileSync(join(artifacts, 'a', 'index.html'), 'utf8')).toBe('<p>New</p>')
  expect(readFileSync(join(artifacts, 'b', 'index.html'), 'utf8')).toBe('<p>Single</p>')
  const current = db.prepare("SELECT reference FROM artifact_versions WHERE artifact_id='a' AND version=2").get() as {
    reference: string
  }
  const kept = JSON.parse(current.reference) as { commit?: string; libraries?: unknown }
  expect(kept.commit).toMatch(/^[0-9a-f]{40}$/)
  expect(kept.libraries).toBeUndefined()
  expect(execFileSync('git', ['-C', join(artifacts, 'a'), 'rev-parse', 'v2'], { encoding: 'utf8' }).trim()).toBe(
    kept.commit,
  )
  db.close()
})

it('reads an artifact as a Page unless it says otherwise', () => {
  const db = openDb(profile())
  db.exec("INSERT INTO artifacts (id, data, current_version, created_at, changed_at) VALUES ('a', '{}', 1, 0, 0)")
  expect(db.prepare("SELECT kind FROM artifacts WHERE id = 'a'").get()).toEqual({ kind: 'page' })
  db.close()
})

it('finds a streamed reply’s row and a tool call’s rows through indexes, not by reading every event', () => {
  const db = openDb(profile())
  const plan = (query: string, ...args: (string | null)[]) =>
    (db.prepare(`EXPLAIN QUERY PLAN ${query}`).all(...args) as { detail: string }[])
      .map((step) => step.detail)
      .join('\n')
  expect(
    plan(
      "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.messageId') IN (?, ?) LIMIT 1",
      's',
      'm',
      null,
    ),
  ).toMatch(/agent_events_message/)
  for (const kind of ['tool-use', 'tool-result'])
    expect(
      plan(
        `SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = '${kind}' AND json_extract(event, '$.toolUseId') = ? AND COALESCE(json_extract(event, '$.agentId'), '') = ? LIMIT 1`,
        's',
        'tool',
        '',
      ),
    ).toMatch(/agent_events_tool/)
  db.close()
})

it('drops the main chat’s, the morning brief’s and the abilities’ state when Ramu becomes threads only, keeping the rest', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  old.exec(
    "INSERT INTO app_state (key, value) VALUES ('ramu-chat', '{}'), ('chat-cleared:t1', '{}'), ('morning-brief', '{}'), ('morning-brief-accounts', '{}'), ('ability-checks', '[]'), ('ability-mcp-checks', '[]'), ('model-preferences', '{}')",
  )
  // The profile as it stood before the last migration ran.
  old.exec('PRAGMA user_version = 2009')
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT key FROM app_state ORDER BY key').all()).toEqual([{ key: 'model-preferences' }])
  db.close()
  expect(versionOf(path)).toBe(2032)
})

it('keeps the built-in connectors and their keys when plugins go, and drops the other plugins’ records', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  const linear = {
    id: 'c1',
    name: 'linear',
    source: { kind: 'built-in', location: 'ramu:built-in/linear' },
    enabled: true,
    installedAt: 5,
    parts: { skills: [], mcp: { linear: 'm1' }, rule: null },
    credentials: { token: { account: 'ada@acme.test', failed: null } },
  }
  const render = {
    id: 'p2',
    name: 'render',
    source: { kind: 'git', location: 'https://github.com/acme/render' },
    enabled: true,
    parts: { skills: ['s1'], mcp: { render: 'm2' }, rule: 'r1' },
    credentials: { token: { account: 'Render', failed: null } },
  }
  const insert = old.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')
  insert.run('plugins:v1', JSON.stringify({ plugins: [linear, render], indexes: [] }))
  insert.run('plugin-credential:c1:token', '{"reference":"x"}')
  insert.run('plugin-credential:p2:token', '{"reference":"y"}')
  old.exec('PRAGMA user_version = 2009')
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT key FROM app_state ORDER BY key').all()).toEqual([
    { key: 'connectors:v1' },
    { key: 'plugin-credential:c1:token' },
  ])
  const { value } = db.prepare("SELECT value FROM app_state WHERE key = 'connectors:v1'").get() as { value: string }
  expect(JSON.parse(value)).toEqual({
    connectors: [
      {
        id: 'c1',
        name: 'linear',
        enabled: true,
        installedAt: 5,
        written: '',
        parts: { skills: [], mcp: { linear: 'm1' } },
        credentials: { token: { account: 'ada@acme.test', failed: null } },
      },
    ],
  })
  db.close()
})

it('marks a profile whose large tool output may be kept apart, keeping rows saved whole before readable', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  const whole = JSON.stringify({
    kind: 'tool-result',
    toolUseId: 'c',
    isError: false,
    summary: '',
    content: [{ type: 'text', text: 'log\n'.repeat(20_000) }],
  })
  old.exec(`INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'no-project', 'T', 'current', 'idle', 0);
            INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES ('s', 't', 'codex', '/', 'idle', 0);`)
  old.prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('s', 1, ?)").run(whole)
  // The profile as the version before kept it, whose large rows are all whole.
  old.exec('PRAGMA user_version = 2011')
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT event FROM agent_events').get()).toEqual({ event: whole })
  db.close()
  expect(versionOf(path)).toBe(2032)
  // An older Ramu, which would show a short form as it is, refuses the profile.
  expect(() => openDb(path, [])).toThrow('written by a newer Ramu')
})

it('looks up a thread’s sessions and routine runs by thread, in a new profile and an upgraded one', () => {
  const plan = (db: DatabaseSync, sql: string) =>
    (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((row) => row.detail).join('\n')
  const sessions = "SELECT id FROM agent_sessions WHERE task_id = 't' AND parent_session_id IS NULL"
  const runs = "SELECT routine_id FROM routine_runs WHERE task_id = 't' LIMIT 1"
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  old.exec('DROP INDEX sessions_by_task; DROP INDEX routine_runs_by_task; PRAGMA user_version = 2012')
  old.close()
  for (const db of [openDb(':memory:'), openDb(path)]) {
    expect(plan(db, sessions)).toContain('sessions_by_task')
    expect(plan(db, runs)).toContain('routine_runs_by_task')
    db.close()
  }
})

it('opens a Ramu 1 artifact card as a Page, which apps can read', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  old.exec(`INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'no-project', 'T', 'current', 'idle', 0);
            INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES ('s', 't', 'codex', '/', 'idle', 0);`)
  const insert = old.prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('s', ?, ?)")
  insert.run(1, JSON.stringify({ kind: 'interactive', reference: { id: 'a', kind: 'design' } }))
  insert.run(2, JSON.stringify({ kind: 'interactive', reference: { id: 'b', kind: 'doc' } }))
  old.exec('PRAGMA user_version = 2020')
  old.close()
  const db = openDb(path)
  const kept = db.prepare('SELECT event FROM agent_events ORDER BY seq').all() as { event: string }[]
  expect(kept.map((row) => JSON.parse(row.event).reference)).toEqual([{ id: 'a' }, { id: 'b', kind: 'doc' }])
  db.close()
})

it('records who archived a thread on a profile made before that was recorded', () => {
  const path = profile()
  const old = openDb(path)
  old.exec(
    "ALTER TABLE tasks DROP COLUMN archived_by; PRAGMA user_version = 2014; INSERT INTO tasks (id, project_id, title, mode, status, created_at, archived_at) VALUES ('t', 'no-project', 'Old', 'current', 'archived', 0, 5)",
  )
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT archived_at AS archivedAt, archived_by AS archivedBy FROM tasks').get()).toEqual({
    archivedAt: 5,
    archivedBy: null,
  })
  db.close()
  expect(versionOf(path)).toBe(2032)
})

it('keeps review summaries apart from file contents, dropping one whose review is rewritten', () => {
  const path = profile()
  const old = openDb(path)
  old.exec(
    "DROP TABLE change_review_summaries; PRAGMA user_version = 2016; INSERT INTO change_reviews (id, task_id, session_id, state, data, created_at) VALUES ('r', 't', 's', 'ready', '{}', 1)",
  )
  old.close()
  const db = openDb(path)
  // Reviews saved before are summarised by the review service, not while the profile opens.
  expect(db.prepare('SELECT COUNT(*) AS count FROM change_review_summaries').get()).toEqual({ count: 0 })
  db.exec("INSERT INTO change_review_summaries VALUES ('r', '{}')")
  db.exec("UPDATE change_reviews SET state = 'failed' WHERE id = 'r'")
  expect(db.prepare('SELECT COUNT(*) AS count FROM change_review_summaries').get()).toEqual({ count: 1 })
  db.exec('UPDATE change_reviews SET data = \'{"id":"r"}\' WHERE id = \'r\'')
  expect(db.prepare('SELECT COUNT(*) AS count FROM change_review_summaries').get()).toEqual({ count: 0 })
  db.exec("INSERT INTO change_review_summaries VALUES ('r', '{}'); DELETE FROM change_reviews WHERE id = 'r'")
  expect(db.prepare('SELECT COUNT(*) AS count FROM change_review_summaries').get()).toEqual({ count: 0 })
  db.close()
  expect(versionOf(path)).toBe(2032)
})

it('adds when a review lost its contents to an older profile, keeping its reviews', () => {
  const path = profile()
  const old = openDb(path)
  old.exec(
    "ALTER TABLE change_reviews DROP COLUMN contents_removed_at; PRAGMA user_version = 2017; INSERT INTO change_reviews VALUES ('r', 't', 's', 'ready', '{}', 1)",
  )
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT id, contents_removed_at AS removed FROM change_reviews').get()).toEqual({
    id: 'r',
    removed: null,
  })
  db.close()
  expect(versionOf(path)).toBe(2032)
})

it('makes new profiles return free space in steps', () => {
  const db = openDb(profile())
  expect(db.prepare('PRAGMA auto_vacuum').get()).toEqual({ auto_vacuum: 2 })
  db.close()
})

it('takes delivery’s waiting messages and cards out of an upgraded profile, leaving other messages', () => {
  const path = profile()
  const db = openDb(path, [])
  db.exec('PRAGMA foreign_keys = OFF')
  const put = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  const queue = (messages: object[], paused = false) => JSON.stringify({ kind: 'queue', messages, paused })
  const landing = { id: 'l', text: 'CI failed', mode: 'queue', about: 'landing' }
  const ship = { id: 's', text: 'Merge it', mode: 'queue', from: { kind: 'ramu', title: '{0} is merged' } }
  const mine = { id: 'm', text: 'Keep going', mode: 'queue' }
  put.run('a', 1, queue([landing, mine, ship]))
  put.run('b', 1, queue([landing], true))
  put.run('b', 2, JSON.stringify({ kind: 'delivery', id: 'd', state: 'queued' }))
  db.prepare("INSERT INTO app_state (key, value) VALUES ('ship:t1', '{}'), ('landing', '[]'), ('kept', '1')").run()
  db.close()

  const upgraded = openDb(path)
  const events = upgraded.prepare('SELECT session_id AS id, event FROM agent_events ORDER BY session_id, seq').all()
  expect(events.map((row) => [row.id, JSON.parse(row.event as string)])).toEqual([
    ['a', { kind: 'queue', messages: [mine], paused: false }],
    ['b', { kind: 'queue', messages: [], paused: false }],
  ])
  expect(upgraded.prepare("SELECT key FROM app_state WHERE key IN ('ship:t1', 'landing', 'kept')").all()).toEqual([
    { key: 'kept' },
  ])
  upgraded.close()
})

it('takes the line to deliver out of saved thread reports and the activity list of an upgraded profile', () => {
  const path = profile()
  // A profile as the release that removed Deliver left it.
  openDb(path, []).close()
  const report = (extra: object) => ({
    kind: 'thread-report',
    taskId: 't',
    title: 'Fix',
    outcome: 'completed',
    ...extra,
  })
  const old = report({ delivery: 'queued', lifecycle: { state: 'waiting', waiting: { on: 'delivery', position: 1 } } })
  const now = report({ lifecycle: { state: 'waiting' } })
  const kept = report({ delivery: 'pushed' })
  const message = (from: object) => ({ kind: 'user-message', text: 'Done', from })
  const queue = (from: object) => ({ kind: 'queue', messages: [{ id: 'm', text: 'Done', mode: 'queue', from }] })
  const activity = (group: string | null) => [
    { id: 'a', tool: 'ship', group },
    { id: 'b', tool: 'x', group: 'files' },
  ]

  const raw = new DatabaseSync(path)
  raw.exec('PRAGMA foreign_keys = OFF; PRAGMA user_version = 2019')
  const put = raw.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  put.run('a', 1, JSON.stringify(message({ ...old, also: [old, kept] })))
  put.run('a', 2, JSON.stringify(queue(old)))
  put.run('a', 3, JSON.stringify({ kind: 'assistant-message', text: '"delivery":"queued"' }))
  const state = raw.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')
  state.run('report-groups', JSON.stringify([{ held: { t: { from: old } } }]))
  state.run('autonomy-activity', JSON.stringify(activity('ship')))
  raw.close()
  const bodies = new DatabaseSync(bodiesPathOf(path))
  bodies.exec('CREATE TABLE event_bodies (nonce TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, body TEXT)')
  bodies.prepare("INSERT INTO event_bodies VALUES ('n', 'a', 2, ?)").run(JSON.stringify(queue(old)))
  bodies.close()

  const upgraded = openDb(path)
  const events = upgraded.prepare('SELECT event FROM agent_events ORDER BY seq').all()
  expect(events.map((row) => JSON.parse(row.event as string))).toEqual([
    message({ ...now, also: [now, kept] }),
    queue(now),
    { kind: 'assistant-message', text: '"delivery":"queued"' },
  ])
  const saved = (key: string) =>
    JSON.parse(upgraded.prepare('SELECT value FROM app_state WHERE key = ?').get(key)!.value as string)
  expect(saved('report-groups')).toEqual([{ held: { t: { from: now } } }])
  expect(saved('autonomy-activity')).toEqual(activity(null))
  upgraded.close()
  const after = new DatabaseSync(bodiesPathOf(path))
  expect(JSON.parse(after.prepare('SELECT body FROM event_bodies').get()!.body as string)).toEqual(queue(now))
  after.close()
})

it('upgrades a profile whose saved bodies file has no table yet', () => {
  const path = profile()
  openDb(path, []).close()
  const raw = new DatabaseSync(path)
  raw.exec('PRAGMA user_version = 2019')
  raw.close()
  // As left by Ramu stopping between creating the file and creating its table.
  const bodies = new DatabaseSync(bodiesPathOf(path))
  bodies.exec('PRAGMA journal_mode = WAL')
  bodies.close()

  openDb(path).close()
  expect(versionOf(path)).toBe(2032)
})

it('clears the standing follows of an older profile, keeping the ones a follow-up still waits on', () => {
  const path = profile()
  const old = openDb(path)
  old.exec(`PRAGMA foreign_keys = OFF;
    ALTER TABLE thread_followers DROP COLUMN once;
    ALTER TABLE thread_followers DROP COLUMN asked_at;
    CREATE TABLE chat_follow_ups (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, note TEXT NOT NULL, thread_ids TEXT NOT NULL, reported TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, label TEXT);
    INSERT INTO thread_followers (follower_task_id, target_task_id, reported, created_at) VALUES ('chat', 'stale', NULL, 1), ('chat', 'awaited', NULL, 1), ('chat', 'heard', NULL, 1);
    INSERT INTO chat_follow_ups (id, task_id, note, thread_ids, reported, created_at) VALUES ('f', 'chat', 'Sum up', '["awaited","heard"]', '["heard"]', 1);
    PRAGMA user_version = 2020`)
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT target_task_id AS target, once, asked_at AS asked FROM thread_followers').all()).toEqual([
    { target: 'awaited', once: 1, asked: null },
  ])
  // Follow-ups are gone since: the upgrade drops what was stored of them.
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'chat_follow%'").all()).toEqual([])
  db.close()
  expect(versionOf(path)).toBe(2032)
})

it('takes the account sign-in and backup key out of an upgraded profile and its kept 1.x copy, and out of both files', () => {
  const path = profile()
  const old = openDb(path, [])
  const put = old.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')
  const secret = 'plain-text-secret'
  for (const key of ['account-session', 'account-backup-key', 'other'])
    put.run(key, JSON.stringify({ hostId: 'h', reference: 'r', token: key === 'other' ? 'kept' : `${secret}-${key}` }))
  old.close()
  const copy = `${path}.v1-backup`
  copyFileSync(path, copy)
  expect(readFileSync(path, 'latin1')).toContain(secret)

  openDb(path).close()
  for (const file of [path, copy]) {
    const db = new DatabaseSync(file)
    const value = (key: string) =>
      JSON.parse(db.prepare('SELECT value FROM app_state WHERE key = ?').get(key)!.value as string)
    expect(value('account-session')).toEqual({ hostId: 'h', reference: 'r' })
    expect(value('account-backup-key')).toEqual({ hostId: 'h', reference: 'r' })
    expect(value('other')).toMatchObject({ token: 'kept' })
    db.close()
    expect(readFileSync(file, 'latin1')).not.toContain(secret)
  }
})

it('takes the changes of deleted messages away from the note that stands on their last number', () => {
  const path = profile()
  const old = openDb(path)
  old.exec(
    `INSERT INTO projects(id,name,created_at) VALUES ('p','Project',1);
INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('t','p','Chat','current','idle',1);
INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('s','t','codex','/tmp','idle',1);`,
  )
  const from = { kind: 'ramu', title: TRIM_MARKER_TITLE, values: { 0: '30' } }
  const insert = old.prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('s', ?, ?)")
  insert.run(8, JSON.stringify({ kind: 'user', text: '', from }))
  insert.run(9, JSON.stringify({ kind: 'user', text: 'kept' }))
  const changed = old.prepare(
    "INSERT INTO change_reviews (id, task_id, session_id, state, data, created_at) VALUES (?, 't', 's', 'ready', ?, 1)",
  )
  changed.run('deleted', JSON.stringify({ startSeq: 2, endSeq: 8 }))
  changed.run('kept', JSON.stringify({ startSeq: 8, endSeq: 12 }))
  old.exec('PRAGMA user_version = 2027')
  old.close()
  const db = openDb(path)
  const ends = db.prepare("SELECT id, json_extract(data, '$.endSeq') AS seq FROM change_reviews ORDER BY id").all()
  expect(ends.map((row) => ({ ...row }))).toEqual([
    { id: 'deleted', seq: 0 },
    { id: 'kept', seq: 12 },
  ])
  db.close()
})

it('takes the place in the conversation from what was recorded about events a clear removed', () => {
  const path = profile()
  const old = openDb(path)
  old.exec(
    `INSERT INTO projects(id,name,created_at) VALUES ('p','Project',1);
INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('t','p','Chat','current','idle',1);
INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('s','t','codex','/tmp','idle',1);
INSERT INTO app_state (key, value) VALUES ('chat-cleared:t', '1000');`,
  )
  // The chat as it is now, its events numbered from 1 again since it was cleared at 1000.
  for (let seq = 1; seq <= 20; seq++)
    old
      .prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('s', ?, ?)")
      .run(seq, JSON.stringify({ kind: 'text', text: 'x', at: 1000 + seq }))
  const learned = (id: string, seq: number, createdAt: number) =>
    old
      .prepare('INSERT INTO learning_jobs VALUES (?, ?, ?, ?)')
      .run(id, 's', seq, JSON.stringify({ id, sessionId: 's', seq, createdAt }))
  learned('past', 800, 900)
  learned('same-number', 5, 500)
  learned('current', 20, 1025)
  const changed = (id: string, startSeq: number, endSeq: number, at: number) =>
    old
      .prepare(
        "INSERT INTO change_reviews (id, task_id, session_id, state, data, created_at) VALUES (?, 't', 's', 'ready', ?, ?)",
      )
      .run(id, JSON.stringify({ id, startSeq, endSeq, files: [] }), at)
  changed('past', 700, 800, 900)
  changed('same-number', 0, 5, 500)
  changed('current', 0, 20, 1001)
  old.exec('PRAGMA user_version = 2026')
  old.close()
  const db = openDb(path)
  const places = (table: string, field: string) =>
    Object.fromEntries(
      (
        db.prepare(`SELECT id, json_extract(data, '$.${field}') AS place FROM ${table}`).all() as {
          id: string
          place: number
        }[]
      ).map(({ id, place }) => [id, place]),
    )
  const jobs = places('learning_jobs', 'seq')
  expect(jobs.current).toBe(20)
  expect(jobs.past).toBeLessThan(0)
  expect(jobs['same-number']).toBeLessThan(0)
  expect(places('change_reviews', 'endSeq')).toEqual({ past: 0, 'same-number': 0, current: 20 })
  db.close()
})

it('drops saved session checkpoints and leaves the thread and its reviews', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  old.exec(`INSERT INTO projects(id,name,created_at) VALUES ('p','Project',1);
    INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('t','p','Chat','current','idle',1);
    INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('s','t','codex','/tmp','idle',1);
    INSERT INTO learning_jobs VALUES ('job', 's', 12, '{"id":"job","seq":12,"status":"applied"}');
    CREATE TABLE session_checkpoints (session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE, data TEXT NOT NULL);
    INSERT INTO session_checkpoints VALUES ('s', '{"sessionId":"s","seq":12,"summary":"Done","updatedAt":7}');
    INSERT INTO app_state (key, value) VALUES ('learning-checkpoint-times', '[1]');
    PRAGMA user_version = 2029`)
  old.close()
  const db = openDb(path)
  expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'session_checkpoints'").get()).toBeUndefined()
  expect(db.prepare("SELECT 1 FROM app_state WHERE key = 'learning-checkpoint-times'").get()).toBeUndefined()
  expect(db.prepare('SELECT id, seq FROM learning_jobs').all()).toEqual([{ id: 'job', seq: 12 }])
  expect(db.prepare('SELECT id FROM agent_sessions').all()).toEqual([{ id: 's' }])
  db.close()
})

it('ends reviews of finished tasks quietly, and keeps what they saved and the skill fixes that wait', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  old.exec(`INSERT INTO projects(id,name,created_at) VALUES ('p','Project',1);
    INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('t','p','Chat','current','idle',1);
    INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('s','t','codex','/tmp','idle',1)`)
  const insert = old.prepare("INSERT INTO learning_jobs VALUES (?, 's', ?, ?)")
  const jobs = [
    ...['queued', 'running', 'failed', 'pending', 'applied', 'undone'].map((status) => ({ id: status, status })),
    { id: 'fix', status: 'pending', inUse: true },
  ]
  jobs.forEach((job, at) => insert.run(job.id, at + 1, JSON.stringify({ ...job, error: 'offline', proposal: '{}' })))
  old.exec(`INSERT INTO managed_skills VALUES ('skill', '{"id":"skill"}');
    INSERT INTO skill_revisions VALUES ('skill', 1, '{"id":"skill"}');
    INSERT INTO app_state (key, value) VALUES ('learning-review-times', '[1]'), ('input-gate:learning:s', '"x"'), ('input-gate:memory-dream:p', '"y"');
    PRAGMA user_version = 2030`)
  old.close()
  const db = openDb(path)
  const read = (db.prepare('SELECT data FROM learning_jobs').all() as { data: string }[]).map((row) =>
    JSON.parse(row.data),
  )
  expect(Object.fromEntries(read.map((job) => [job.id, job.status]))).toEqual({
    queued: 'dismissed',
    running: 'dismissed',
    failed: 'dismissed',
    pending: 'dismissed',
    applied: 'applied',
    undone: 'undone',
    fix: 'pending',
  })
  expect(read.find((job) => job.id === 'failed')).toMatchObject({ error: null, proposal: '{}' })
  expect(db.prepare('SELECT count(*) AS n FROM managed_skills, skill_revisions').get()).toEqual({ n: 1 })
  expect(db.prepare("SELECT key FROM app_state WHERE key LIKE '%learning%' OR key LIKE 'input-gate%'").all()).toEqual([
    { key: 'input-gate:memory-dream:p' },
  ])
  db.close()
})

it('takes the branches Ramu made from the worktrees it still has, not from their names', () => {
  const path = profile()
  openDb(path).close()
  const old = new DatabaseSync(path)
  old.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'Shop', 0);
    INSERT INTO repositories (id, project_id, name, root) VALUES ('r', 'p', 'web', '/web');
    INSERT INTO workspaces (id, project_id, name, created_at) VALUES ('w1', 'p', 'A', 0), ('w2', 'p', 'B', 0);
    INSERT INTO bindings (task_id, repo_id, mode, cwd, task_branch, base_ref, setup_state) VALUES
      ('w1', 'r', 'worktree', '/w1', 'feat/made', 'main', 'ready'),
      ('w2', 'r', 'worktree', '/w2', 'ramu/adopted', 'main', 'ready');
    INSERT INTO app_state (key, value) VALUES ('worktree-branch:w1:r', '"abc"');
    DROP TABLE created_branches;
    PRAGMA user_version = 2028`)
  old.close()
  const db = openDb(path)
  expect(db.prepare('SELECT repo_id, name, start_oid, from_title FROM created_branches').all()).toEqual([
    { repo_id: 'r', name: 'feat/made', start_oid: 'abc', from_title: 0 },
  ])
  db.close()
})

it('sorts in memory, so reading a long list writes nothing to disk', () => {
  const db = openDb(profile())
  expect(db.prepare('PRAGMA temp_store').get()).toEqual({ temp_store: 2 })
  db.close()
})
