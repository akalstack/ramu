// The one conversion from Ramu 1.x. A profile the last 1.x release wrote (its database and settings.json) is brought to
// 2.0 on the first start, in the database's transaction, after a copy of it is kept beside it. Nothing else in 2.0
// reads a 1.x table, column or settings name.
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES, type ManagedSkill } from '@ramu/shared/types'
import { preferenceLayerFromV1, preferencesFromV1 } from '@ramu/shared/v1Settings'
import { convertV1Artifacts } from './interactive/v1Artifacts'
import { READ_ONLY_SKILL_NOTE, skillName } from './connectors/folder'

/** The last 1.x release; a profile from before it is refused with this name, so the person knows what to install. */
export const V1_LAST_RELEASE = '1.1.0-beta.23'
/** The schema version that release stamps: its baseline of 36 and five migrations. */
const V1_LAST_SCHEMA = 41
/** Builds between that release and 2.0 stamped up to 44; every step below is safe to repeat, so they convert too. */
const V1_PRERELEASE_SCHEMA = 44

/** Where the 1.x copy of a profile is kept, beside each file it copies. */
const COPY_SUFFIX = '.v1-backup'
const SETTINGS = 'settings.json'

/** Whether a database's `user_version` says the last 1.x release (or a build after it, before 2.0) wrote it. */
export const isV1Schema = (version: number) => version >= V1_LAST_SCHEMA && version <= V1_PRERELEASE_SCHEMA

const copiesOf = (directory: string) => ({
  database: join(directory, `ramu.db${COPY_SUFFIX}`),
  settings: join(directory, SETTINGS + COPY_SUFFIX),
})

/**
 * Keeps the 1.x database and settings beside the profile before converting it. A copy left by a conversion that failed
 * is of the same profile, so it is replaced.
 */
export function keepV1Copy(db: DatabaseSync, path: string) {
  const directory = dirname(path)
  const { database, settings } = copiesOf(directory)
  rmSync(database, { force: true })
  // VACUUM INTO writes one consistent file, including what the write-ahead log still holds.
  db.prepare('VACUUM INTO ?').run(database)
  if (existsSync(join(directory, SETTINGS))) copyFileSync(join(directory, SETTINGS), settings)
}

/** Whether a 1.x copy is still kept in this profile folder. */
export const hasV1Copy = (directory: string) => Object.values(copiesOf(directory)).some((path) => existsSync(path))

/** Deletes the kept 1.x copy; the converted profile is not touched. */
export function removeV1Copy(directory: string) {
  for (const path of Object.values(copiesOf(directory))) rmSync(path, { force: true })
}

/** Brings a 1.x profile to the 2.0 schema and data. Runs inside the caller's transaction. */
export function convertV1Profile(db: DatabaseSync, path: string) {
  addV2Tables(db)
  convertRoutines(db)
  convertV1Artifacts(db)
  const directory = path === ':memory:' ? null : dirname(path)
  convertConnectors(db, directory)
  const review = convertCustomAgents(db)
  convertStoredPreferences(db, review)
  convertWindowLayout(db)
  convertSavedApprovals(db)
  if (directory) {
    moveConnectorsFolder(directory)
    convertSettingsFile(join(directory, SETTINGS), review)
    // 2.0 hosts never start a Live Activity while Ramu is closed, so the push-to-start tokens 1.x kept go.
    rmSync(join(directory, 'mobile-live-activities-starts.json'), { force: true })
  }
}

/**
 * What 2.0 changed in the 1.x schema: cleanup's dates and deleted threads, routine failover, no thread summaries or
 * advice marks.
 */
function addV2Tables(db: DatabaseSync) {
  const columns = (table: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name)
  const tasks = columns('tasks')
  for (const column of ['opened_at', 'archived_at'])
    if (!tasks.includes(column)) db.exec(`ALTER TABLE tasks ADD COLUMN ${column} INTEGER`)
  if (!columns('schedule_runs').includes('term'))
    db.exec('ALTER TABLE schedule_runs ADD COLUMN term INTEGER NOT NULL DEFAULT 0')
  db.exec(`
CREATE TABLE IF NOT EXISTS routine_copies (
    id TEXT PRIMARY KEY, host_id TEXT NOT NULL, term INTEGER NOT NULL, data TEXT NOT NULL, received_at INTEGER NOT NULL,
    last_reached_at INTEGER NOT NULL
  );
CREATE TABLE IF NOT EXISTS deleted_threads (
    task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, project_name TEXT, title TEXT NOT NULL, result TEXT,
    links TEXT NOT NULL DEFAULT '[]', deleted_at INTEGER NOT NULL
  );
CREATE INDEX IF NOT EXISTS deleted_threads_by_time ON deleted_threads(deleted_at);
`)
  // Thread summaries went in 2.0; the morning brief and each thread's card say what they said.
  db.exec(
    "DROP TABLE IF EXISTS library_summary_chats; DROP TABLE IF EXISTS library_summaries; DELETE FROM app_state WHERE key = 'summaries-last-run-at'",
  )
  // The 2.0 advisor reports from a thread of its own, so 1.x's marks of advice read in a thread go.
  db.exec('DROP TABLE IF EXISTS advice_reads')
  // An artifact saved without a kind is a Page in 2.0, not a 1.x App. SQLite cannot change a column's default in place,
  // so the table is rebuilt; foreign keys are off during the conversion, so its versions and records stay attached.
  const artifacts = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'artifacts'").get() as {
    sql: string
  }
  if (artifacts.sql.includes("DEFAULT 'app'"))
    db.exec(`
CREATE TABLE artifacts_v2 (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'page', data TEXT NOT NULL, current_version INTEGER NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, changed_at INTEGER NOT NULL
  );
INSERT INTO artifacts_v2 SELECT id, kind, data, current_version, pinned, created_at, changed_at FROM artifacts;
DROP TABLE artifacts;
ALTER TABLE artifacts_v2 RENAME TO artifacts;
`)
}

/**
 * 1.x called routines schedules: its tables, a run's saved state, a chat's "routine saved" event and the run a question
 * belongs to all take the 2.0 names.
 */
function convertRoutines(db: DatabaseSync) {
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
    (table) => table.name,
  )
  if (tables.includes('schedules'))
    db.exec(`
ALTER TABLE schedules RENAME TO routines;
ALTER TABLE schedule_runs RENAME TO routine_runs;
ALTER TABLE routine_runs RENAME COLUMN schedule_id TO routine_id;
DROP INDEX IF EXISTS schedule_due;
CREATE INDEX IF NOT EXISTS routine_due ON routines(state, next_run_at);
`)
  db.exec(`
UPDATE app_state SET key = 'routine-run-' || substr(key, 14) WHERE key LIKE 'schedule-run-%';
UPDATE app_state SET value = replace(value, '"scheduleId":', '"routineId":') WHERE key LIKE 'webhook-log:%';
UPDATE agent_events SET event = json_set(json_remove(event, '$.schedule'), '$.kind', 'routine', '$.routine', event -> '$.schedule')
  WHERE json_extract(event, '$.kind') = 'schedule';
UPDATE agent_events SET event = replace(event, '"scheduleRunId":', '"routineRunId":') WHERE event LIKE '%"scheduleRunId":%';
`)
}

/** A custom agent as 1.x saved it. */
interface CustomAgent {
  id: string
  name: string
  description: string
  instructions: string
  model: unknown
  readOnly: boolean
}

/** The 1.x starters that **Review before pull requests** replaces, as Ramu added them. */
const REVIEW_STARTERS: Omit<CustomAgent, 'id' | 'model'>[] = [
  {
    name: 'second-opinion',
    description: 'Gives an independent second look at a plan or a change.',
    instructions:
      'Give an independent second opinion on the current plan or the latest changes. Look for wrong assumptions, missed cases, simpler approaches and anything that could break for people using it. Lead with what you would change and why, then what looks right. Do not repeat what the lead already said.',
    readOnly: true,
  },
  {
    name: 'simplifier',
    description: 'Finds ways to make a change smaller and simpler.',
    instructions:
      'Read the latest changes and point out what could be simpler: duplicated code, abstractions nothing needs, dead code, long functions, and existing helpers the change could reuse. Suggest concrete edits with file paths, most valuable first. Leave style-only changes out.',
    readOnly: true,
  },
]

const untouchedReviewStarter = (agent: CustomAgent) =>
  !agent.model &&
  REVIEW_STARTERS.some(
    (starter) =>
      starter.name === agent.name &&
      starter.description === agent.description &&
      starter.instructions === agent.instructions &&
      starter.readOnly === agent.readOnly,
  )

const readState = <T>(db: DatabaseSync, key: string): T | undefined => {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
  return row ? (JSON.parse(row.value) as T) : undefined
}
const writeState = (db: DatabaseSync, key: string, value: unknown) =>
  db
    .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value))

/** Strings in a saved value with one path prefix replaced, at any depth. */
const withPrefix = (value: unknown, from: string, to: string): unknown =>
  typeof value === 'string'
    ? value.startsWith(from)
      ? to + value.slice(from.length)
      : value
    : Array.isArray(value)
      ? value.map((entry) => withPrefix(entry, from, to))
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withPrefix(entry, from, to)]))
        : value

/**
 * 1.x kept plugins and Shared MCP servers; 2.0 calls them connectors and MCP connectors. Their saved state moves to the
 * 2.0 keys, and the installed copies' paths follow their folder from `plugins` to `connectors` in the profile.
 */
function convertConnectors(db: DatabaseSync, directory: string | null) {
  const plugins = readState<{ plugins?: unknown[] } & Record<string, unknown>>(db, 'plugins:v1')
  const shared = readState<unknown>(db, 'shared-mcp:v1')
  db.prepare("DELETE FROM app_state WHERE key IN ('plugins:v1', 'shared-mcp:v1')").run()
  const moved = (value: unknown) =>
    directory ? withPrefix(value, join(directory, 'plugins') + sep, join(directory, 'connectors') + sep) : value
  if (plugins && typeof plugins === 'object') {
    const { plugins: installed, ...rest } = plugins
    writeState(db, 'connectors:v1', moved({ ...rest, connectors: installed ?? [] }))
  }
  if (shared !== undefined) writeState(db, 'mcp-connectors:v1', moved(shared))
}

/** The installed connectors' folder takes its 2.0 name, unless a 2.0 one is already there. */
function moveConnectorsFolder(directory: string) {
  const from = join(directory, 'plugins')
  const to = join(directory, 'connectors')
  if (existsSync(from) && !existsSync(to)) renameSync(from, to)
}

/**
 * Each saved custom agent becomes a skill of the person's own with its instructions, inside the connector that brought
 * it if one did, so the connector's next update replaces it. Untouched review starters turn on **Review before pull
 * requests** instead; returns whether one did.
 */
function convertCustomAgents(db: DatabaseSync): boolean {
  const saved = readState<CustomAgent[] | null>(db, 'custom-agents')
  db.prepare("DELETE FROM app_state WHERE key = 'custom-agents'").run()
  if (!Array.isArray(saved)) return false
  const connectors = readState<{ connectors?: { parts: { skills: string[]; agents?: string[] } }[] }>(
    db,
    'connectors:v1',
  )
  const names = new Set(
    (db.prepare('SELECT data FROM managed_skills').all() as { data: string }[])
      .map((row) => JSON.parse(row.data) as ManagedSkill)
      .filter((skill) => skill.projectId === null)
      .map((skill) => skill.name),
  )
  const insert = db.prepare('INSERT INTO managed_skills (id, data) VALUES (?, ?)')
  const revision = db.prepare('INSERT INTO skill_revisions (skill_id, revision, data) VALUES (?, 1, ?)')
  let review = false
  for (const [index, agent] of saved.entries()) {
    if (untouchedReviewStarter(agent)) {
      review = true
      continue
    }
    const name = skillName(agent.name) || `agent-${index + 1}`
    if (names.has(name)) continue
    names.add(name)
    const now = Date.now()
    const instructions = agent.instructions.trim()
    const skill: ManagedSkill = {
      id: randomUUID(),
      projectId: null,
      name,
      description: agent.description.trim() || name,
      content: agent.readOnly ? `${instructions}\n\n${READ_ONLY_SKILL_NOTE}` : instructions,
      pinned: true,
      status: 'active',
      revision: 1,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
      useCount: 0,
      sourceSessionId: '',
      sourceSeq: 0,
      changedBy: 'user',
    }
    insert.run(skill.id, JSON.stringify(skill))
    revision.run(skill.id, JSON.stringify(skill))
    for (const connector of connectors?.connectors ?? [])
      if (connector.parts.agents?.includes(agent.id)) connector.parts.skills.push(skill.id)
  }
  if (connectors) writeState(db, 'connectors:v1', connectors)
  return review
}

const withReview = (preferences: Record<string, unknown>, review: boolean) => {
  if (!review) return preferences
  const current = preferences.pullRequestReview
  return {
    ...preferences,
    pullRequestReview: {
      ...DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES,
      ...(current && typeof current === 'object' ? current : {}),
      enabled: true,
    },
  }
}

/** The 1.x pages that are a 2.0 page or Work tab under another name; Customize and Usage went into Settings. */
const V1_PAGES: Record<string, string> = {
  inbox: 'needs-you',
  schedules: 'routines',
  artifacts: 'artifacts',
  pulls: 'pulls',
  customize: 'ramu',
  usage: 'ramu',
}

/** The saved window layout opens the 2.0 place for the 1.x page it was on. */
function convertWindowLayout(db: DatabaseSync) {
  const layout = readState<Record<string, unknown>>(db, 'workspace')
  if (!layout || typeof layout !== 'object' || typeof layout.sidebar !== 'string') return
  const page = V1_PAGES[layout.sidebar]
  if (page) writeState(db, 'workspace', { ...layout, sidebar: page })
}

/**
 * Saved approvals match an exact request by a hash of its tool and input, so one for a tool 2.0 renamed (the
 * `plugin_*` tools are `connector_*`) can never match again and is dropped. Approvals saved before they carried a
 * label get the one Settings shows for them.
 */
function convertSavedApprovals(db: DatabaseSync) {
  const rows = db.prepare("SELECT key, value FROM app_state WHERE key LIKE 'permission-approval:v1:%'").all() as {
    key: string
    value: string
  }[]
  for (const row of rows) {
    let meta: Record<string, unknown>
    try {
      meta = JSON.parse(row.value) as Record<string, unknown>
    } catch {
      continue
    }
    if (typeof meta.label === 'string' && /^mcp__ramu__plugin_/.test(meta.label))
      db.prepare('DELETE FROM app_state WHERE key = ?').run(row.key)
    else if (typeof meta.label !== 'string')
      writeState(db, row.key, { ...meta, label: 'Exact request (previous version)' })
  }
}

/** Preferences kept in the database (a host with no settings file) and the phone's preference layer. */
function convertStoredPreferences(db: DatabaseSync, review: boolean) {
  const preferences = readState<Record<string, unknown>>(db, 'app-preferences')
  if (preferences && typeof preferences === 'object')
    writeState(db, 'app-preferences', withReview(preferencesFromV1(preferences), review))
  const layer = readState<unknown>(db, 'preference-layer-mobile')
  if (layer !== undefined) writeState(db, 'preference-layer-mobile', preferenceLayerFromV1(layer))
}

/**
 * The host's settings file in its 2.0 shape. A file that is not valid JSON is left for the settings store to report,
 * as it would any hand edit it cannot read.
 */
function convertSettingsFile(path: string, review: boolean) {
  let saved: Record<string, unknown> = {}
  if (existsSync(path)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
      saved = parsed as Record<string, unknown>
    } catch {
      return
    }
  } else if (!review) return
  const temporary = `${path}.${randomUUID()}.tmp`
  writeFileSync(temporary, JSON.stringify(withReview(preferencesFromV1(saved), review), null, 2) + '\n', {
    mode: 0o600,
  })
  renameSync(temporary, path)
}
