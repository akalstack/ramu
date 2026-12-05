import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { ManagedSkill } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { READ_ONLY_SKILL_NOTE } from '../src/connectors/folder'
import { hasV1Copy, removeV1Copy } from '../src/v1Profile'
import { createV1Profile } from './fixtures/v1Profile'

const SECOND_OPINION = {
  id: 'a1',
  name: 'second-opinion',
  description: 'Gives an independent second look at a plan or a change.',
  instructions:
    'Give an independent second opinion on the current plan or the latest changes. Look for wrong assumptions, missed cases, simpler approaches and anything that could break for people using it. Lead with what you would change and why, then what looks right. Do not repeat what the lead already said.',
  model: null,
  readOnly: true,
}
const REVIEWER = {
  id: 'a2',
  name: 'Security Reviewer',
  description: 'Checks changes for security problems.',
  instructions: '  Look for injection and leaked secrets.  ',
  model: null,
  readOnly: true,
}
const FROM_PLUGIN = { ...REVIEWER, id: 'a3', name: 'test-writer', instructions: 'Write tests.', readOnly: false }

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A profile folder holding a database and settings file as the last 1.x release left them, with some work in it. */
function v1Folder(settings: Record<string, unknown> | null = { autoProjectSelection: false, notifyAgentDone: false }) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-v1-profile-'))
  dirs.push(dir)
  const db = createV1Profile(join(dir, 'ramu.db'))
  db.exec(`
    INSERT INTO projects (id, name, created_at, root) VALUES ('p', 'api', 1, '/code/api');
    INSERT INTO repositories (id, project_id, name, root) VALUES ('r', 'p', 'api', '/code/api');
    INSERT INTO workspaces (id, project_id, name, created_at) VALUES ('w', 'p', 'main', 1);
    INSERT INTO tasks (id, project_id, title, mode, status, created_at, workspace_id) VALUES ('t', 'p', 'Fix the date test', 'current', 'done', 2, 'w');
    INSERT INTO agent_sessions (id, task_id, repo_id, provider, cwd, state, created_at) VALUES ('s', 't', 'r', 'codex', '/code/api', 'idle', 2);
    INSERT INTO agent_events (session_id, seq, event) VALUES ('s', 1, '{"kind":"user","text":"fix the flaky date test"}');
    INSERT INTO schedules VALUES ('nightly', '{"name":"Nightly"}', 'active', 10, 3);
    INSERT INTO schedule_runs (id, schedule_id, due_at, status, created_at) VALUES ('run', 'nightly', 9, 'completed', 9);
    INSERT INTO change_reviews VALUES ('rev', 't', 's', 'ready', '{"summary":"ok"}', 4);
    INSERT INTO memories (id, kind, title, content, created_at, updated_at) VALUES ('m', 'user', 'Tabs', 'Use tabs', 5, 5);
    INSERT INTO artifacts (id, data, current_version, created_at, changed_at) VALUES ('board', '{"title":"Board"}', 1, 6, 6);
    INSERT INTO artifact_versions VALUES ('board', 1, '{"id":"board","version":1,"title":"Board","kind":"diagram","network":{"resources":[],"connect":[]}}', '<p>drawn</p>', NULL, '[{"path":"diagram.mmd","content":"flowchart LR\\n  A-->B\\n"}]');
  `)
  const state = db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')
  state.run('custom-agents', JSON.stringify([SECOND_OPINION, REVIEWER, FROM_PLUGIN]))
  state.run('plugins:v1', JSON.stringify({ plugins: [{ parts: { skills: [], agents: ['a3'] } }] }))
  state.run('workspace', JSON.stringify({ openTaskIds: ['t'], activeTaskId: 't', sidebar: 'schedules' }))
  state.run(
    'preference-layer-mobile',
    JSON.stringify({
      v: 1,
      fields: { recentChatMode: { value: true, at: 1, by: 'phone' }, accent: { value: 'teal', at: 1, by: 'phone' } },
    }),
  )
  db.close()
  if (settings) writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings))
  return dir
}

const read = (db: DatabaseSync, sql: string) => db.prepare(sql).all()
const stateOf = (db: DatabaseSync, key: string) => {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
  return row ? JSON.parse(row.value) : undefined
}

/** Every table's columns and foreign keys and every index, so two databases compare by their whole shape. */
function shape(db: DatabaseSync) {
  const objects = db
    .prepare(
      "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE 'session_search_fts_%' ORDER BY type, name",
    )
    .all() as { type: string; name: string }[]
  return objects.map(({ type, name }) => ({
    type,
    name,
    detail:
      type === 'table'
        ? [db.prepare(`PRAGMA table_xinfo(${name})`).all(), db.prepare(`PRAGMA foreign_key_list(${name})`).all()]
        : type === 'index'
          ? db.prepare(`PRAGMA index_xinfo(${name})`).all()
          : null,
  }))
}

it('converts a profile from the last 1.x release once, with its work intact and the 2.0 schema', () => {
  const dir = v1Folder()
  const starts = join(dir, 'mobile-live-activities-starts.json')
  writeFileSync(starts, JSON.stringify([{ deviceId: 'phone-a', token: 'b'.repeat(64) }]))
  const db = openDb(join(dir, 'ramu.db'))
  // 2.0 hosts never start a Live Activity, so the push-to-start tokens 1.x kept go.
  expect(existsSync(starts)).toBe(false)
  const fresh = openDb(':memory:')
  expect(shape(db)).toEqual(shape(fresh))
  fresh.close()
  expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2002 })
  expect(read(db, 'SELECT id, name, root FROM projects ORDER BY id')).toEqual([
    { id: 'no-project', name: 'No project', root: null },
    { id: 'p', name: 'api', root: '/code/api' },
  ])
  expect(read(db, 'SELECT id, title, status, opened_at, archived_at FROM tasks')).toEqual([
    { id: 't', title: 'Fix the date test', status: 'done', opened_at: null, archived_at: null },
  ])
  expect(read(db, 'SELECT id, provider FROM agent_sessions')).toEqual([{ id: 's', provider: 'codex' }])
  expect(read(db, "SELECT session_id FROM session_search_fts WHERE session_search_fts MATCH 'flaky'")).toEqual([
    { session_id: 's' },
  ])
  expect(read(db, 'SELECT id, state FROM routines')).toEqual([{ id: 'nightly', state: 'active' }])
  expect(read(db, 'SELECT id, routine_id, term FROM routine_runs')).toEqual([
    { id: 'run', routine_id: 'nightly', term: 0 },
  ])
  expect(read(db, 'SELECT id, state FROM change_reviews')).toEqual([{ id: 'rev', state: 'ready' }])
  expect(read(db, 'SELECT id, title FROM memories')).toEqual([{ id: 'm', title: 'Tabs' }])
  // A 1.x diagram is a Doc in 2.0.
  expect(read(db, 'SELECT id, kind FROM artifacts')).toEqual([{ id: 'board', kind: 'doc' }])
  expect(read(db, 'SELECT COUNT(*) AS n FROM artifact_versions')).toEqual([{ n: 1 }])
  // Each converted artifact gets its own folder, with its current version as a commit.
  expect(existsSync(join(dir, 'artifacts', 'board', '.git'))).toBe(true)
  db.close()
  const again = openDb(join(dir, 'ramu.db'))
  expect(read(again, 'SELECT COUNT(*) AS n FROM managed_skills')).toEqual([{ n: 2 }])
  again.close()
})

it('runs the migrations added since 2.0 on a converted 1.x profile', () => {
  const dir = v1Folder()
  const db = openDb(join(dir, 'ramu.db'), [(next) => next.exec('ALTER TABLE projects ADD COLUMN pinned INTEGER')])
  expect(read(db, "SELECT pinned FROM projects WHERE name = 'api'")).toEqual([{ pinned: null }])
  expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2001 })
  db.close()
})

it('turns custom agents into skills, and untouched review starters into Review before pull requests', () => {
  const dir = v1Folder()
  const db = openDb(join(dir, 'ramu.db'))
  const skills = (read(db, 'SELECT data FROM managed_skills') as { data: string }[])
    .map((row) => JSON.parse(row.data) as ManagedSkill)
    .sort((a, b) => a.name.localeCompare(b.name))
  expect(skills).toEqual([
    expect.objectContaining({
      name: 'security-reviewer',
      description: REVIEWER.description,
      content: `Look for injection and leaked secrets.\n\n${READ_ONLY_SKILL_NOTE}`,
      projectId: null,
      status: 'active',
      changedBy: 'user',
    }),
    expect.objectContaining({ name: 'test-writer', content: 'Write tests.' }),
  ])
  expect(read(db, 'SELECT COUNT(*) AS n FROM skill_revisions')).toEqual([{ n: 2 }])
  expect(stateOf(db, 'custom-agents')).toBeUndefined()
  // The plugin that brought an agent is a connector that now owns its skill, so its next update replaces it.
  const writer = skills.find((skill) => skill.name === 'test-writer')
  expect(stateOf(db, 'connectors:v1')).toEqual({ connectors: [{ parts: { skills: [writer?.id], agents: ['a3'] } }] })
  db.close()
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
  expect(settings.pullRequestReview).toEqual({ enabled: true, step: null })
})

it('maps saved settings to 2.0 and drops the removed ones', () => {
  const dir = v1Folder({
    autoProjectSelection: false,
    notifyAgentDone: false,
    agentThreads: false,
    keepAwake: true,
    keepAwakeWhen: 'always',
    accent: 'teal',
    intelligence: { summaryInterval: 'weekly', autoTitles: true },
  })
  openDb(join(dir, 'ramu.db')).close()
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
  expect(settings).toEqual({
    accent: 'teal',
    keepAwake: true,
    threadsStartThreads: false,
    notifications: { muted: ['done', 'failed', 'input'] },
    intelligence: { autoTitles: true },
    pullRequestReview: { enabled: true, step: null },
  })
  const db = new DatabaseSync(join(dir, 'ramu.db'))
  expect(stateOf(db, 'preference-layer-mobile')).toEqual({
    v: 1,
    fields: { accent: { value: 'teal', at: 1, by: 'phone' } },
  })
  db.close()
})

it('keeps a routine’s saved run state, webhook log, chat event and waiting question under the 2.0 names', () => {
  const dir = v1Folder()
  const v1 = new DatabaseSync(join(dir, 'ramu.db'))
  const state = v1.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')
  state.run('schedule-run-prompt:run', JSON.stringify({ prompt: 'Check CI' }))
  state.run('webhook-log:nightly', JSON.stringify([{ id: 'd', scheduleId: 'nightly', outcome: 'started' }]))
  v1.exec(`
    INSERT INTO agent_events (session_id, seq, event) VALUES ('s', 2, '{"kind":"schedule","schedule":{"id":"nightly","name":"Nightly"}}');
    INSERT INTO agent_events (session_id, seq, event) VALUES ('s', 3, '{"kind":"question","requestId":"q","scheduleRunId":"run"}');
  `)
  v1.close()
  openDb(join(dir, 'ramu.db')).close()
  const db = new DatabaseSync(join(dir, 'ramu.db'))
  expect(stateOf(db, 'routine-run-prompt:run')).toEqual({ prompt: 'Check CI' })
  expect(stateOf(db, 'schedule-run-prompt:run')).toBeUndefined()
  expect(stateOf(db, 'webhook-log:nightly')).toEqual([{ id: 'd', routineId: 'nightly', outcome: 'started' }])
  const events = (
    db.prepare("SELECT event FROM agent_events WHERE session_id = 's' AND seq > 1 ORDER BY seq").all() as {
      event: string
    }[]
  ).map((row) => JSON.parse(row.event))
  expect(events).toEqual([
    { kind: 'routine', routine: { id: 'nightly', name: 'Nightly' } },
    { kind: 'question', requestId: 'q', routineRunId: 'run' },
  ])
  db.close()
})

it('keeps plugins and Shared MCP servers as connectors, with their installed copies in the connectors folder', () => {
  const dir = v1Folder()
  const installed = join(dir, 'plugins', 'installed', 'p1', 'abc')
  mkdirSync(installed, { recursive: true })
  writeFileSync(join(installed, 'plugin.json'), '{"name":"render"}')
  const v1 = new DatabaseSync(join(dir, 'ramu.db'))
  v1.prepare('UPDATE app_state SET value = ? WHERE key = ?').run(
    JSON.stringify({
      plugins: [{ id: 'p1', root: installed, parts: { skills: [], agents: [] } }],
      indexes: [{ url: 'https://example.com/index' }],
    }),
    'plugins:v1',
  )
  const policy = { connections: [{ id: 'c1', transport: { type: 'stdio', command: join(installed, 'server.js') } }] }
  v1.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run(
    'shared-mcp:v1',
    JSON.stringify({ version: 1, hostId: 'h', policy, calls: [] }),
  )
  v1.close()
  openDb(join(dir, 'ramu.db')).close()
  const db = new DatabaseSync(join(dir, 'ramu.db'))
  const root = join(dir, 'connectors', 'installed', 'p1', 'abc')
  expect(stateOf(db, 'connectors:v1')).toEqual({
    connectors: [{ id: 'p1', root, parts: { skills: [], agents: [] } }],
    indexes: [{ url: 'https://example.com/index' }],
  })
  expect(stateOf(db, 'mcp-connectors:v1').policy.connections[0].transport.command).toBe(join(root, 'server.js'))
  expect(stateOf(db, 'plugins:v1')).toBeUndefined()
  expect(stateOf(db, 'shared-mcp:v1')).toBeUndefined()
  db.close()
  expect(existsSync(join(root, 'plugin.json'))).toBe(true)
  expect(existsSync(join(dir, 'plugins'))).toBe(false)
})

it('opens the saved window layout on the 2.0 place for the 1.x page it was on', () => {
  const dir = v1Folder()
  openDb(join(dir, 'ramu.db')).close()
  const db = new DatabaseSync(join(dir, 'ramu.db'))
  expect(stateOf(db, 'workspace')).toEqual({ openTaskIds: ['t'], activeTaskId: 't', sidebar: 'routines' })
  db.close()
})

it('drops saved approvals for renamed tools, and labels ones saved without a label', () => {
  const dir = v1Folder()
  const setup = new DatabaseSync(join(dir, 'ramu.db'))
  const key = (action: string) => `permission-approval:v1:${JSON.stringify(['claude-code', action, 'user', null])}`
  const state = setup.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')
  state.run(key('a'), JSON.stringify({ createdAt: 1, label: 'mcp__ramu__plugin_install: vercel' }))
  state.run(key('b'), JSON.stringify({ createdAt: 2, label: 'Bash: npm test' }))
  state.run(key('c'), JSON.stringify({ createdAt: 3 }))
  setup.close()
  openDb(join(dir, 'ramu.db')).close()
  const db = new DatabaseSync(join(dir, 'ramu.db'))
  expect(stateOf(db, key('a'))).toBeUndefined()
  expect(stateOf(db, key('b'))).toEqual({ createdAt: 2, label: 'Bash: npm test' })
  expect(stateOf(db, key('c'))).toEqual({ createdAt: 3, label: 'Exact request (previous version)' })
  db.close()
})

it('keeps a copy of the 1.x profile beside it until it is removed', () => {
  const dir = v1Folder()
  const original = readFileSync(join(dir, 'settings.json'), 'utf8')
  openDb(join(dir, 'ramu.db')).close()
  expect(hasV1Copy(dir)).toBe(true)
  expect(readFileSync(join(dir, 'settings.json.v1-backup'), 'utf8')).toBe(original)
  const copy = new DatabaseSync(join(dir, 'ramu.db.v1-backup'))
  expect(copy.prepare('PRAGMA user_version').get()).toEqual({ user_version: 41 })
  expect(copy.prepare("SELECT value FROM app_state WHERE key = 'custom-agents'").get()).toBeDefined()
  copy.close()
  removeV1Copy(dir)
  expect(hasV1Copy(dir)).toBe(false)
  expect(existsSync(join(dir, 'ramu.db.v1-backup'))).toBe(false)
  expect(existsSync(join(dir, 'ramu.db'))).toBe(true)
})

it('converts a profile with no settings file, writing one only for what it has to keep', () => {
  const dir = v1Folder(null)
  openDb(join(dir, 'ramu.db')).close()
  expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).toEqual({
    pullRequestReview: { enabled: true, step: null },
  })
  expect(existsSync(join(dir, 'settings.json.v1-backup'))).toBe(false)
})

it('leaves the 1.x profile as it was when the conversion fails', () => {
  const dir = v1Folder()
  const db = new DatabaseSync(join(dir, 'ramu.db'))
  db.prepare("UPDATE app_state SET value = '[' WHERE key = 'custom-agents'").run()
  db.close()
  expect(() => openDb(join(dir, 'ramu.db'))).toThrow()
  const after = new DatabaseSync(join(dir, 'ramu.db'))
  expect(after.prepare('PRAGMA user_version').get()).toEqual({ user_version: 41 })
  expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'deleted_threads'").get()).toBeUndefined()
  after.close()
})

it.each([36, 40, 3])('refuses a profile older than the last 1.x release (schema %i) without changing it', (version) => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-v1-profile-'))
  dirs.push(dir)
  const path = join(dir, 'ramu.db')
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE kept (id INTEGER); PRAGMA user_version = ${version};`)
  old.close()
  expect(() => openDb(path)).toThrow(
    'is from a Ramu older than 1.1.0-beta.23. Install Ramu 1.1.0-beta.23 and open it once to update your data, then open this version again.',
  )
  const again = new DatabaseSync(path)
  expect(again.prepare('PRAGMA user_version').get()).toEqual({ user_version: version })
  again.close()
  expect(hasV1Copy(dir)).toBe(false)
})
