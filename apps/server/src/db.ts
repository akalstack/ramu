// SQLite metadata store (node:sqlite, built into Node and Electron).
// Source files stay on disk; only projects, tasks, bindings, sessions and UI state live here.
import { DatabaseSync } from 'node:sqlite'
import { convertV1Artifacts } from './interactive/v1Artifacts'

/** The schema version the first public release (0.1.0) stamps; profiles from earlier builds are not read. */
const BASELINE = 36

/**
 * Schema changes since the first public release, oldest first: entry `i` upgrades a profile from version
 * `BASELINE + i` to the next, in the same transaction as the new version stamp. Change SCHEMA (what a new profile is
 * created with) and add an entry here (what an existing profile needs) together, and never edit a released entry:
 * people's threads and settings live in these files.
 */
const MIGRATIONS: ((db: DatabaseSync) => void)[] = [
  // Listing every review sorted its whole JSON into a temporary file on each call: tens of MB written per refresh.
  // A released build may already have had it added by hand to stop the writes, so it can exist before this runs.
  (db) => db.exec('CREATE INDEX IF NOT EXISTS reviews_by_time ON change_reviews(created_at)'),
  // Daily recaps were removed: their items, and the state that scheduled and gated them, have no reader left.
  (db) =>
    db.exec(
      "DROP TABLE IF EXISTS recap_items; DELETE FROM app_state WHERE key LIKE 'recap-%' OR key = 'input-gate:recap'",
    ),
  // Each streamed piece of a reply or its thinking finds the row it updates by message id, which read every event of
  // the session as JSON: work that grew with the thread on every token.
  (db) =>
    db.exec(
      "CREATE INDEX IF NOT EXISTS agent_events_message ON agent_events(session_id, json_extract(event, '$.messageId'))",
    ),
  // The same for each tool call and its result, found by the call's id: every one read all the session's tool output.
  (db) =>
    db.exec(
      "CREATE INDEX IF NOT EXISTS agent_events_tool ON agent_events(session_id, json_extract(event, '$.toolUseId'), json_extract(event, '$.kind'))",
    ),
  // Model calls Ramu makes for its own work (titles, commit messages, reviews, memory upkeep) live in no thread, so
  // the cost report counts them from here.
  (db) => db.exec(OWN_WORK_USAGE),
  // Cleanup archives a thread done a week without being opened and deletes one archived for a month, so each thread
  // keeps when it was last opened and archived; a deleted thread leaves a small record session search still finds.
  (db) => {
    const columns = (db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]).map((column) => column.name)
    for (const column of ['opened_at', 'archived_at'])
      if (!columns.includes(column)) db.exec(`ALTER TABLE tasks ADD COLUMN ${column} INTEGER`)
    db.exec(DELETED_THREADS)
  },
  // Routines fail over between linked hosts: each run records which term of its routine queued it, and a standby keeps
  // copies of the routines it stands by for.
  (db) => {
    const columns = db.prepare('PRAGMA table_info(schedule_runs)').all() as { name: string }[]
    if (!columns.some((column) => column.name === 'term'))
      db.exec('ALTER TABLE schedule_runs ADD COLUMN term INTEGER NOT NULL DEFAULT 0')
    db.exec(ROUTINE_COPIES)
  },
  // Ramu 2 keeps two artifact kinds, Page and Doc: every version of another kind opens as one of them.
  (db) => convertV1Artifacts(db),
]

const ROUTINE_COPIES = `
CREATE TABLE IF NOT EXISTS routine_copies (
    id TEXT PRIMARY KEY, host_id TEXT NOT NULL, term INTEGER NOT NULL, data TEXT NOT NULL, received_at INTEGER NOT NULL,
    last_reached_at INTEGER NOT NULL
  );
`

const OWN_WORK_USAGE = `
CREATE TABLE IF NOT EXISTS own_work_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, purpose TEXT NOT NULL, provider TEXT NOT NULL,
    model TEXT NOT NULL, account_id TEXT NOT NULL, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER,
    cost REAL
  );
CREATE INDEX IF NOT EXISTS own_work_usage_by_time ON own_work_usage(at);
`

const DELETED_THREADS = `
CREATE TABLE IF NOT EXISTS deleted_threads (
    task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, project_name TEXT, title TEXT NOT NULL, result TEXT,
    links TEXT NOT NULL DEFAULT '[]', deleted_at INTEGER NOT NULL
  );
CREATE INDEX IF NOT EXISTS deleted_threads_by_time ON deleted_threads(deleted_at);
`

const SCHEMA = `
CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    root TEXT,
    position INTEGER,
    aliases TEXT NOT NULL DEFAULT '[]',
    description TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE repositories (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    name TEXT NOT NULL,
    root TEXT NOT NULL,
    UNIQUE (project_id, root),
    UNIQUE (project_id, name)
  );

CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('current', 'worktree')),
    status TEXT NOT NULL,
    ui_state TEXT,
    created_at INTEGER NOT NULL,
    workspace_id TEXT REFERENCES workspaces(id),
    title_source TEXT NOT NULL DEFAULT 'prompt',
    pinned_at INTEGER,
    done_at INTEGER,
    title_revision INTEGER NOT NULL DEFAULT 0,
    title_generation_state TEXT NOT NULL DEFAULT 'idle',
    title_auto_attempted INTEGER NOT NULL DEFAULT 0,
    title_needs_refinement INTEGER NOT NULL DEFAULT 0,
    title_refinement_attempted INTEGER NOT NULL DEFAULT 0,
    opened_at INTEGER,
    archived_at INTEGER
  );

CREATE TABLE agent_events (
    session_id TEXT NOT NULL REFERENCES agent_sessions(id),
    seq INTEGER NOT NULL,
    event TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (session_id, seq)
  );

CREATE TABLE app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

CREATE TABLE agent_sessions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    repo_id TEXT REFERENCES repositories(id),
    provider TEXT NOT NULL,
    cwd TEXT NOT NULL,
    additional_dirs TEXT NOT NULL DEFAULT '[]',
    covers TEXT NOT NULL DEFAULT '[]',
    state TEXT NOT NULL,
    provider_session_id TEXT,
    created_at INTEGER NOT NULL,
    settings TEXT NOT NULL DEFAULT '{"provider":"claude-code","model":"","effort":null,"access":"full","autoFallback":true}',
    parent_session_id TEXT
  );

CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

CREATE TABLE bindings (
    task_id TEXT NOT NULL REFERENCES workspaces(id),
    repo_id TEXT NOT NULL REFERENCES repositories(id),
    mode TEXT NOT NULL,
    cwd TEXT NOT NULL,
    task_branch TEXT,
    base_ref TEXT,
    setup_state TEXT NOT NULL,
    setup_error TEXT,
    PRIMARY KEY (task_id, repo_id)
  );

CREATE TABLE schedules (id TEXT PRIMARY KEY, data TEXT NOT NULL, state TEXT NOT NULL, next_run_at INTEGER, created_at INTEGER NOT NULL);

CREATE TABLE schedule_runs (id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    due_at INTEGER NOT NULL, task_id TEXT, session_id TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    retry_at INTEGER, error TEXT, created_at INTEGER NOT NULL, term INTEGER NOT NULL DEFAULT 0, UNIQUE(schedule_id, due_at));
${ROUTINE_COPIES}

CREATE TABLE change_reviews (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, session_id TEXT, state TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);

CREATE TABLE agent_recovery (session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE, queue_paused INTEGER NOT NULL DEFAULT 0);

CREATE TABLE memories (id TEXT PRIMARY KEY, project_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]',
    importance INTEGER NOT NULL DEFAULT 3, status TEXT NOT NULL DEFAULT 'active', archived_reason TEXT, source TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_used_at INTEGER, use_count INTEGER NOT NULL DEFAULT 0, expires_at INTEGER);

CREATE TABLE memory_events (id INTEGER PRIMARY KEY AUTOINCREMENT, memory_id TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT, before TEXT, at INTEGER NOT NULL);

CREATE TABLE managed_skills (id TEXT PRIMARY KEY, data TEXT NOT NULL);

CREATE TABLE skill_revisions (skill_id TEXT NOT NULL REFERENCES managed_skills(id) ON DELETE CASCADE, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(skill_id, revision));

CREATE TABLE learning_jobs (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE, seq INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE(session_id, seq));

CREATE TABLE session_checkpoints (session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE, data TEXT NOT NULL);

CREATE TABLE library_summaries (id TEXT PRIMARY KEY, period_start INTEGER NOT NULL, period_end INTEGER NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);

CREATE TABLE library_summary_chats (summary_id TEXT NOT NULL REFERENCES library_summaries(id) ON DELETE CASCADE, task_id TEXT NOT NULL PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, created_at INTEGER NOT NULL);

CREATE TABLE installed_skill_revisions (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL, reason TEXT, session_id TEXT, at INTEGER NOT NULL);

CREATE TABLE session_provider_sessions (
    session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    account_id TEXT NOT NULL,
    provider_session_id TEXT NOT NULL,
    last_seq INTEGER NOT NULL,
    context_max INTEGER,
    updated_at INTEGER NOT NULL,
    model TEXT,
    context_used INTEGER,
    PRIMARY KEY (session_id, provider, account_id)
  );

CREATE TABLE interactive_previews (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
    input TEXT NOT NULL, result TEXT NOT NULL, created_at INTEGER NOT NULL
  );

CREATE TABLE interactive_versions (
    id TEXT NOT NULL, version INTEGER NOT NULL, session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, request_signature TEXT NOT NULL, reference TEXT NOT NULL, html TEXT NOT NULL, preview TEXT, files TEXT,
    PRIMARY KEY(id,version), UNIQUE(session_id,request_id)
  );

CREATE TABLE task_title_jobs (
      task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('automatic', 'refinement', 'manual')),
      settings TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
    );

CREATE TABLE model_context_windows (
      provider TEXT NOT NULL, account_id TEXT NOT NULL, model TEXT NOT NULL,
      context_max INTEGER NOT NULL, PRIMARY KEY (provider, account_id, model)
    );

CREATE TABLE background_terminals (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    data TEXT NOT NULL
  );

CREATE TABLE rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    body TEXT NOT NULL,
    project_id TEXT,
    providers TEXT NOT NULL DEFAULT '[]',
    activation TEXT NOT NULL DEFAULT 'always',
    enabled INTEGER NOT NULL DEFAULT 1,
    revision INTEGER NOT NULL DEFAULT 1,
    paths TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

CREATE TABLE rule_revisions (
    rule_id TEXT NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    name TEXT NOT NULL,
    body TEXT NOT NULL,
    paths TEXT NOT NULL DEFAULT '[]',
    at INTEGER NOT NULL,
    PRIMARY KEY (rule_id, revision)
  );

CREATE TABLE task_title_waits (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    settings TEXT NOT NULL,
    due_at INTEGER NOT NULL
  );

CREATE TABLE advice_reads (
    session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE,
    read_rev INTEGER NOT NULL
  );

CREATE TABLE thread_links (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    source_task_id TEXT,
    source_session_id TEXT,
    target_task_id TEXT NOT NULL UNIQUE,
    target_session_id TEXT,
    depth INTEGER NOT NULL,
    reported TEXT,
    created_at INTEGER NOT NULL,
    source_device TEXT,
    source_host TEXT,
    source_title TEXT
  );

CREATE TABLE remote_threads (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL,
      remote_task_id TEXT,
      title TEXT NOT NULL,
      source_task_id TEXT,
      source_session_id TEXT,
      state TEXT NOT NULL,
      request TEXT,
      reported TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      retry_until INTEGER
    );

CREATE TABLE interactive_media (
    id TEXT NOT NULL, version INTEGER NOT NULL, wide TEXT, light TEXT, checks TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY(id,version)
  );
CREATE TABLE artifacts (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'page', data TEXT NOT NULL, current_version INTEGER NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, changed_at INTEGER NOT NULL
  );
CREATE TABLE artifact_versions (
    artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, version INTEGER NOT NULL,
    reference TEXT NOT NULL, html TEXT NOT NULL, preview TEXT, files TEXT, PRIMARY KEY(artifact_id,version)
  );
CREATE TABLE artifact_state (
    artifact_id TEXT PRIMARY KEY REFERENCES artifacts(id) ON DELETE CASCADE, state TEXT NOT NULL,
    revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
CREATE TABLE artifact_records (
    artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, collection TEXT NOT NULL, id TEXT NOT NULL,
    data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(artifact_id,collection,id)
  );
CREATE TABLE artifact_files (
    artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, id TEXT NOT NULL, mime TEXT NOT NULL,
    data BLOB NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(artifact_id,id)
  );
CREATE TABLE artifact_runs (
    id TEXT PRIMARY KEY, artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
CREATE TABLE artifact_shares (
    token TEXT PRIMARY KEY, artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, data TEXT NOT NULL,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
  );
CREATE TABLE interactive_exports (
    id TEXT NOT NULL, version INTEGER NOT NULL, format TEXT NOT NULL, digest TEXT NOT NULL, name TEXT NOT NULL,
    mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(id,version,format)
  );
CREATE TABLE session_context (
    session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE, selection TEXT NOT NULL, data TEXT NOT NULL
  );
${OWN_WORK_USAGE}
${DELETED_THREADS}
CREATE INDEX artifact_records_by_artifact ON artifact_records(artifact_id, collection, created_at);
CREATE INDEX artifact_runs_by_artifact ON artifact_runs(artifact_id, created_at);

CREATE VIRTUAL TABLE session_search_fts USING fts5(session_id UNINDEXED, seq UNINDEXED, text, tokenize='unicode61');

CREATE VIEW session_search_messages AS
    SELECT rowid AS id, session_id, seq,
      CASE json_extract(event, '$.kind')
        WHEN 'content' THEN (SELECT group_concat(json_extract(value, '$.text'), char(10)) FROM json_each(event, '$.content') WHERE json_extract(value, '$.type') = 'text')
        ELSE json_extract(event, '$.text') END AS text
    FROM agent_events
    WHERE json_extract(event, '$.kind') IN ('user', 'text', 'content') AND json_extract(event, '$.agentId') IS NULL;

CREATE INDEX schedule_due ON schedules(state, next_run_at);

CREATE INDEX run_queue ON schedule_runs(status, retry_at);

CREATE INDEX reviews_by_session ON change_reviews(session_id, created_at);

CREATE INDEX reviews_by_time ON change_reviews(created_at);

CREATE INDEX sessions_by_parent ON agent_sessions(parent_session_id);

CREATE INDEX memories_by_scope ON memories(status, project_id);

CREATE INDEX memory_events_by_memory ON memory_events(memory_id, at);

CREATE INDEX library_summary_chats_by_summary ON library_summary_chats(summary_id);

CREATE INDEX installed_skill_revisions_by_path ON installed_skill_revisions(path, id);

CREATE INDEX interactive_versions_by_session ON interactive_versions(session_id);

CREATE INDEX interactive_previews_by_session ON interactive_previews(session_id,created_at);

CREATE INDEX background_terminals_task ON background_terminals(task_id);

CREATE INDEX agent_events_rev ON agent_events(session_id, rev);

CREATE UNIQUE INDEX bindings_worktree_path ON bindings(cwd) WHERE mode = 'worktree';

CREATE UNIQUE INDEX bindings_worktree_branch ON bindings(repo_id, task_branch) WHERE mode = 'worktree' AND task_branch IS NOT NULL;

CREATE INDEX thread_links_source ON thread_links(source_task_id);

CREATE INDEX thread_links_group ON thread_links(group_id);

CREATE INDEX remote_threads_source ON remote_threads(source_task_id);

CREATE INDEX agent_events_kind ON agent_events(session_id, json_extract(event, '$.kind'), seq);
CREATE INDEX agent_events_message ON agent_events(session_id, json_extract(event, '$.messageId'));
CREATE INDEX agent_events_tool ON agent_events(session_id, json_extract(event, '$.toolUseId'), json_extract(event, '$.kind'));

CREATE TRIGGER session_search_insert AFTER INSERT ON agent_events BEGIN
    INSERT INTO session_search_fts(rowid, session_id, seq, text) SELECT id, session_id, seq, text FROM session_search_messages WHERE id=new.rowid AND text IS NOT NULL;
  END;

CREATE TRIGGER session_search_delete AFTER DELETE ON agent_events BEGIN
    DELETE FROM session_search_fts WHERE rowid=old.rowid;
  END;

CREATE TRIGGER session_search_update AFTER UPDATE ON agent_events BEGIN
    DELETE FROM session_search_fts WHERE rowid=old.rowid;
    INSERT INTO session_search_fts(rowid, session_id, seq, text) SELECT id, session_id, seq, text FROM session_search_messages WHERE id=new.rowid AND text IS NOT NULL;
  END;

INSERT INTO projects (id, name, created_at) VALUES ('no-project', 'No project', 0);
`

export type Db = DatabaseSync

export function openDb(path: string, migrations = MIGRATIONS): Db {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;')
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  const latest = BASELINE + migrations.length
  const refuse = (message: string) => {
    db.close()
    throw new Error(message)
  }
  if (version > latest)
    refuse(
      `${path} was written by a newer Ramu (schema ${version}; this build reads up to ${latest}). Update Ramu to open it.`,
    )
  if (version !== 0 && version < BASELINE)
    refuse(`${path} is from a Ramu build before 0.1.0 (schema ${version}). Move the file aside to start fresh.`)
  if (version !== latest) {
    db.exec('BEGIN')
    try {
      if (version === 0) db.exec(SCHEMA)
      else for (const migrate of migrations.slice(version - BASELINE)) migrate(db)
      db.exec(`PRAGMA user_version = ${latest}`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      db.close()
      throw err
    }
  }
  db.exec('PRAGMA foreign_keys = ON;')
  return db
}
