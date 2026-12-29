// SQLite metadata store (node:sqlite, built into Node and Electron).
// Source files stay on disk; only projects, tasks, bindings, sessions and UI state live here.
import { keepStatements } from './preparedStatements'
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isBuiltInConnector } from '@ramu/shared/builtInConnectors'
import { TRIM_MARKER_TITLE } from '@ramu/shared/chat/messageJump'
import { commitArtifactFolders } from './interactive/folders'
import { V1_LAST_RELEASE, convertV1Profile, isV1Schema, keepV1Copy, v1CopyOf } from './v1Profile'
import { bodiesPathOf, keepBodiesApart, SORT_IN_MEMORY } from './agent/eventBodies'

/**
 * `PRAGMA user_version` of a 2.0 profile: 2000 plus the migrations below it has run. 1.x stamped 36 to 44, so a number
 * alone says which generation wrote a file, and the 1.x range is converted once rather than migrated step by step.
 */
const BASELINE = 2000

/**
 * Schema changes since 2.0, oldest first: entry `i` upgrades a profile from version `BASELINE + i` to the next, in the
 * same transaction as the new version stamp. Change SCHEMA (what a new profile is created with) and add an entry here
 * (what an existing profile needs) together, and never edit a released entry: people's threads and settings live in
 * these files.
 */
const TOPIC_TABLES = `CREATE TABLE IF NOT EXISTS ramu_topics (id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, projects TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, closed_at INTEGER);
CREATE TABLE IF NOT EXISTS ramu_topic_threads (task_id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES ramu_topics(id) ON DELETE CASCADE, moved_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ramu_topic_channels (channel_id TEXT NOT NULL, conversation_id TEXT NOT NULL, thread TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, topic_id TEXT REFERENCES ramu_topics(id) ON DELETE SET NULL, link TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (channel_id, conversation_id, thread));`

/**
 * Threads whose reports reach a thread that did not start them: it messaged them, or the person asked it to follow. A
 * thread has one starter but can have several followers.
 */
const THREAD_FOLLOWERS_FIRST = `CREATE TABLE IF NOT EXISTS thread_followers (follower_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, target_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, reported TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (follower_task_id, target_task_id));
CREATE INDEX IF NOT EXISTS thread_followers_target ON thread_followers(target_task_id);`
/**
 * `once` ends the link after the thread's next final report; the person asking to follow leaves it standing. `asked_at`
 * is when the message whose reply is awaited was sent.
 */
const THREAD_FOLLOWERS = `CREATE TABLE IF NOT EXISTS thread_followers (follower_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, target_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, reported TEXT, created_at INTEGER NOT NULL, once INTEGER NOT NULL DEFAULT 0, asked_at INTEGER, PRIMARY KEY (follower_task_id, target_task_id));
CREATE INDEX IF NOT EXISTS thread_followers_target ON thread_followers(target_task_id);`

/**
 * A topic's own settings beside its title and projects: what its chat is told, its icon and model, and the conversation
 * it was moved out of the main chat with (`carried`).
 */
const TOPIC_SETTINGS = `ALTER TABLE ramu_topics ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
ALTER TABLE ramu_topics ADD COLUMN icon TEXT;
ALTER TABLE ramu_topics ADD COLUMN model TEXT;
ALTER TABLE ramu_topics ADD COLUMN carried TEXT;`

/** Folders in Ramu's list and where each topic sits there; a topic with no position follows the arranged ones. */
const TOPIC_FOLDERS = `CREATE TABLE IF NOT EXISTS ramu_topic_folders (id TEXT PRIMARY KEY, title TEXT NOT NULL, position INTEGER NOT NULL, created_at INTEGER NOT NULL);
ALTER TABLE ramu_topics ADD COLUMN position INTEGER;
ALTER TABLE ramu_topics ADD COLUMN folder_id TEXT REFERENCES ramu_topic_folders(id) ON DELETE SET NULL;`

/** Follow-ups, since removed: the older migrations below still read the table before the last one drops it. */
const CHAT_FOLLOW_UPS_FIRST = `CREATE TABLE IF NOT EXISTS chat_follow_ups (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, note TEXT NOT NULL, thread_ids TEXT NOT NULL, reported TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS chat_follow_ups_task ON chat_follow_ups(task_id);`

/**
 * Turns that were running when the service stopped and have not been resumed since. A session reads as restored after
 * a restart whether or not its turn had ended, so only these were interrupted; the rest finished before the restart.
 */
/** When a topic's first message was started, so it is made once. */
const TOPIC_WELCOMED = `ALTER TABLE ramu_topics ADD COLUMN welcomed_at INTEGER;`
const INTERRUPTED_TURNS = `CREATE TABLE IF NOT EXISTS agent_interrupted_turns (session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE, at INTEGER NOT NULL);`

/** Messages a device sent under its own request id, so a repeat is never queued twice; see `agent/submittedRequests.ts`. */
const SUBMITTED_REQUESTS = `CREATE TABLE IF NOT EXISTS agent_submitted_requests (session_id TEXT NOT NULL, request_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (session_id, request_id));
CREATE INDEX IF NOT EXISTS submitted_requests_by_time ON agent_submitted_requests(at);`

/**
 * One row per finished turn (a `result` event), so the cost report and activity read a small indexed table instead of
 * parsing every transcript. Triggers keep it in step with every write to the events, whoever makes it. The provider,
 * model and login are the thread's when the turn was saved, where the result does not name them. `cost` is what the
 * provider reported; `running_total` marks a cost that is the process's running total (Claude results saved before
 * `turnCost`, and Antigravity's), from which a reader takes each turn's share.
 */
const turnCostsOf = (events: string) => `SELECT e.session_id, e.seq, json_extract(e.event, '$.at'), s.provider,
    COALESCE(json_extract(e.event, '$.model'), json_extract(s.settings, '$.model'), ''),
    COALESCE(json_extract(e.event, '$.accountId'), json_extract(s.settings, '$.accountId'), 'default'),
    json_extract(e.event, '$.tokens.input'), json_extract(e.event, '$.tokens.output'),
    json_extract(e.event, '$.tokens.cacheRead'), json_extract(e.event, '$.tokens.cacheWrite'),
    json_extract(e.event, '$.costUsd'),
    s.provider IN ('claude-code', 'antigravity') AND json_extract(e.event, '$.turnCost') IS NULL
  FROM ${events} JOIN agent_sessions s ON s.id = e.session_id WHERE json_extract(e.event, '$.kind') = 'result'`
const NEW_EVENT = '(SELECT new.session_id AS session_id, new.seq AS seq, new.event AS event) e'
const TURN_COSTS = `CREATE TABLE IF NOT EXISTS turn_costs (
    session_id TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER, provider TEXT NOT NULL, model TEXT NOT NULL,
    account_id TEXT NOT NULL, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER, cost REAL,
    running_total INTEGER NOT NULL, PRIMARY KEY (session_id, seq)
  ) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS turn_costs_by_time ON turn_costs(at);
CREATE TRIGGER IF NOT EXISTS turn_costs_insert AFTER INSERT ON agent_events
  WHEN json_extract(new.event, '$.kind') = 'result' BEGIN
    INSERT OR REPLACE INTO turn_costs ${turnCostsOf(NEW_EVENT)};
  END;
CREATE TRIGGER IF NOT EXISTS turn_costs_delete AFTER DELETE ON agent_events BEGIN
    DELETE FROM turn_costs WHERE session_id = old.session_id AND seq = old.seq;
  END;
CREATE TRIGGER IF NOT EXISTS turn_costs_update AFTER UPDATE OF session_id, seq, event ON agent_events BEGIN
    DELETE FROM turn_costs WHERE session_id = old.session_id AND seq = old.seq;
    INSERT OR REPLACE INTO turn_costs ${turnCostsOf(NEW_EVENT)};
  END;`

/** Indexes for what is read per thread; see the migration that adds them. */
const THREAD_LOOKUPS = `CREATE INDEX IF NOT EXISTS sessions_by_task ON agent_sessions(task_id, parent_session_id);
CREATE INDEX IF NOT EXISTS routine_runs_by_task ON routine_runs(task_id);`

/**
 * What lists show of each saved turn's changes: its review without the files' contents, which can be megabytes a turn
 * and are read only when one review is opened. Writing `data` drops the row's summary, so a writer that does not keep
 * it leaves it to be made again instead of stale.
 */
const REVIEWS_BY_THREAD = 'CREATE INDEX IF NOT EXISTS reviews_by_thread ON change_reviews(task_id, created_at);'
const CHANGE_REVIEW_SUMMARIES = `CREATE TABLE IF NOT EXISTS change_review_summaries (id TEXT PRIMARY KEY, summary TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS change_review_summary_stale AFTER UPDATE OF data ON change_reviews BEGIN
    DELETE FROM change_review_summaries WHERE id = OLD.id;
  END;
CREATE TRIGGER IF NOT EXISTS change_review_summary_delete AFTER DELETE ON change_reviews BEGIN
    DELETE FROM change_review_summaries WHERE id = OLD.id;
  END;`

/**
 * When each thread was last active and which helpers still run. Queries name these indexes with INDEXED BY and repeat
 * their conditions word for word, since SQLite uses a partial index only then.
 */
const LIST_LOOKUPS = `CREATE INDEX IF NOT EXISTS agent_events_activity ON agent_events(session_id, json_extract(event, '$.at'))
  WHERE json_extract(event, '$.kind') IN ('user', 'result') AND json_extract(event, '$.steered') IS NULL AND json_extract(event, '$.agentId') IS NULL;
CREATE INDEX IF NOT EXISTS agent_events_running ON agent_events(session_id)
  WHERE json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.status') = 'running';`

/**
 * Takes the place in the conversation from what was recorded about removed events, as `conversationCut` does when it is
 * cleared. A learning review is made after the event it names, so one older than that event is about another. A change
 * review of a removed turn ends past the conversation, or was made before the chat was last cleared, or ends after one
 * made later does.
 */
const PLACES_AFTER_CLEAR = `UPDATE learning_jobs SET seq = -rowid, data = json_set(data, '$.seq', -rowid)
  WHERE seq > 0 AND COALESCE((SELECT COALESCE(json_extract(e.event, '$.at'), 0) FROM agent_events e
    WHERE e.session_id = learning_jobs.session_id AND e.seq = learning_jobs.seq), 9e15) > json_extract(data, '$.createdAt');
CREATE TEMP TABLE review_ends AS SELECT id, task_id, session_id, created_at, json_extract(data, '$.endSeq') AS end_seq
  FROM change_reviews WHERE session_id IS NOT NULL AND json_extract(data, '$.endSeq') > 0;
CREATE INDEX temp.review_ends_by_session ON review_ends(session_id, created_at);
UPDATE change_reviews SET data = json_set(data, '$.startSeq', 0, '$.endSeq', 0) WHERE id IN (
  SELECT r.id FROM review_ends r
  WHERE r.end_seq > (SELECT COALESCE(MAX(seq), 0) FROM agent_events WHERE session_id = r.session_id)
    OR r.created_at < COALESCE((SELECT CAST(value AS INTEGER) FROM app_state WHERE key = 'chat-cleared:' || r.task_id), 0)
    OR EXISTS (SELECT 1 FROM review_ends n
      WHERE n.session_id = r.session_id AND n.created_at > r.created_at AND n.end_seq < r.end_seq));
DROP TABLE review_ends;`

const CREATED_BRANCHES = `CREATE TABLE IF NOT EXISTS created_branches (
    repo_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    start_oid TEXT,
    from_title INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (repo_id, name)
  )`

const MIGRATIONS: Migration[] = [
  // Every kept artifact gets its own folder, a Git repository with its current version as a commit, since threads now
  // build pages there instead of Ramu's compiler, whose library versions no version records any more.
  (db, path) => {
    db.exec(
      "UPDATE artifact_versions SET reference=json_remove(reference,'$.libraries'); UPDATE interactive_versions SET reference=json_remove(reference,'$.libraries'); DELETE FROM app_state WHERE key='artifact-library-checks'",
    )
    if (path !== ':memory:') commitArtifactFolders(db, join(dirname(path), 'artifacts'))
  },
  // Other hosts' threads this host can continue from their last checkpoint.
  (db) =>
    db.exec(
      'CREATE TABLE IF NOT EXISTS thread_checkpoints (task_id TEXT PRIMARY KEY, host_id TEXT NOT NULL, device_id TEXT NOT NULL, data TEXT NOT NULL, received_at INTEGER NOT NULL)',
    ),
  // Topics: topic chats beside Ramu's chat, the threads moved into them, and the chat-app threads, topics and groups
  // bound to them (a group bound to no topic was sent back to the main chat on purpose).
  (db) => db.exec(TOPIC_TABLES),
  // Threads Ramu's chat follows.
  (db) => db.exec(THREAD_FOLLOWERS_FIRST),
  // Topics as chats of their own: instructions, icon, model, and what Move to a topic carried over. Only the columns a
  // profile lacks are added, since a profile whose tables were made by an earlier step of this run already has them.
  (db) => {
    const has = new Set(
      (db.prepare('PRAGMA table_info(ramu_topics)').all() as { name: string }[]).map((column) => column.name),
    )
    for (const statement of TOPIC_SETTINGS.split(';').map((entry) => entry.trim()))
      if (statement && !has.has(statement.split(' ')[5]!)) db.exec(statement)
  },
  // Folders in Ramu's list, and the order and folder of each topic the person arranged there. As for the topic settings
  // above, only the columns a profile lacks are added.
  (db) => {
    const has = new Set(
      (db.prepare('PRAGMA table_info(ramu_topics)').all() as { name: string }[]).map((column) => column.name),
    )
    for (const statement of TOPIC_FOLDERS.split(';').map((entry) => entry.trim()))
      if (statement && !(statement.startsWith('ALTER') && has.has(statement.split(' ')[5]!))) db.exec(statement)
  },
  // Follow-ups in Ramu's chat and its topics.
  (db) => db.exec(CHAT_FOLLOW_UPS_FIRST),
  // Turns a restart interrupted, so a thread that had finished before it is not reported as interrupted.
  (db) => db.exec(INTERRUPTED_TURNS),
  // When a topic's first message was started, so it is made once and never again on reopen, sync or restore.
  // When each topic's first message was started. Only added where missing, as for the topic settings above.
  (db) => {
    const has = (db.prepare('PRAGMA table_info(ramu_topics)').all() as { name: string }[]).some(
      (column) => column.name === 'welcomed_at',
    )
    if (!has) db.exec(TOPIC_WELCOMED)
  },
  // Ramu is threads only: the main chat, its topics and the morning brief are gone. Their threads stay as ordinary
  // threads; only the tables and keys that marked them as chats go, and the brief's state with the mail it read.
  // Abilities are gone too, so their kept live checks go with them. Plugins are gone: Ramu's built-in connectors keep
  // their records, keys and parts under their own key.
  (db) => {
    db.exec(
      "DROP TABLE IF EXISTS ramu_topic_channels; DROP TABLE IF EXISTS ramu_topic_threads; DROP TABLE IF EXISTS ramu_topics; DROP TABLE IF EXISTS ramu_topic_folders; DELETE FROM app_state WHERE key IN ('ramu-chat', 'morning-brief', 'morning-brief-accounts', 'ability-checks', 'ability-mcp-checks') OR key LIKE 'chat-cleared:%'",
    )
    keepConnectors(db)
  },
  // Finished turns in a table of their own, filled from every result saved so far, so the cost report and activity
  // stop parsing every transcript.
  (db) => db.exec(`${TURN_COSTS}\nINSERT OR IGNORE INTO turn_costs ${turnCostsOf('agent_events e')};`),
  // Nothing to change in the file: from this version a tool's large event row keeps only a short form, its whole event
  // kept beside the profile (`agent/eventBodies.ts`). The version stops an older Ramu, which would show the short forms
  // as they are, from opening it.
  () => {},
  // A thread's sessions and routine runs looked up by thread: the thread list asks for them once per thread, and without
  // these each ask read every session and every run.
  (db) => db.exec(THREAD_LOOKUPS),
  // Added to follow-ups, which the last migration drops; kept empty so later versions keep their numbers.
  () => {},
  // Who archived each thread (the person, a thread's agent or Ramu), for the bar an archived thread opens with.
  (db) => {
    const columns = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]
    if (!columns.some((column) => column.name === 'archived_by'))
      db.exec('ALTER TABLE tasks ADD COLUMN archived_by TEXT')
  },
  // Follow-ups a phone sent under its own request id, so sending one again after a lost answer never queues it twice.
  (db) => db.exec(SUBMITTED_REQUESTS),
  // Review summaries apart from the files' contents, so listing reviews stops parsing every file Ramu ever saved. The
  // reviews saved so far get theirs in the background after start (`ReviewService.recover`): parsing them all here
  // would hold the first start of a large profile for many seconds.
  (db) => db.exec(CHANGE_REVIEW_SUMMARIES),
  // When a review's files' contents were dropped, so the retention sweep (`ReviewService.removeOldContents`) finds the
  // reviews still holding them without reading every saved file. The sweep itself runs in small slices after start:
  // rewriting a large profile's reviews here would hold the first start. The version also stops an older Ramu, which
  // would draw a review without contents as every line removed, from opening the profile.
  (db) => {
    const columns = db.prepare('PRAGMA table_info(change_reviews)').all() as { name: string }[]
    if (!columns.some((column) => column.name === 'contents_removed_at'))
      db.exec('ALTER TABLE change_reviews ADD COLUMN contents_removed_at INTEGER')
  },
  // Deliver, its landing line and Ship are gone: agents land work themselves. Their transcript cards, saved state and
  // messages still waiting in a thread's queue have nothing left to show, resume or ask for.
  (db, path) => {
    dropDeliveryMessages(db, 'agent_events', 'event')
    // A large queue's whole event is kept in the database of its own, and reads come from there.
    changeSavedBodies(path, (bodies) => dropDeliveryMessages(bodies, 'event_bodies', 'body'))
    db.exec(
      `DELETE FROM agent_events WHERE json_extract(event, '$.kind') = 'delivery';
DELETE FROM app_state WHERE key IN ('ship-runs', 'ship-activity', 'ship-delivery-queue', 'ship-archive-after', 'landing', 'delivery-main-ci', 'delivery-deploys')
  OR key LIKE 'ship:%' OR key LIKE 'delivery-return:%' OR key LIKE 'delivery-landed:%' OR key LIKE 'delivery-last:%'
  OR key LIKE 'delivery-failure:%' OR key LIKE 'delivery-landings:%' OR key LIKE 'deliver-checks-ask:%'
  OR key LIKE 'deliver-checks-unasked:%' OR key LIKE 'delivery-flaky:%' OR key LIKE 'thread-deliver-after-turn:%'
  OR key LIKE 'thread-landing-report:%'`,
    )
  },
  // Deliver's removal also took away values that saved data still holds, which every app refuses to read: the `queued`
  // delivery of a thread report, its wait in the line to deliver, and the `ship` group of the activity list.
  (db, path) => {
    dropDeliveryLine(db, 'agent_events', 'event')
    dropDeliveryLine(db, 'app_state', 'value')
    changeSavedBodies(path, (bodies) => dropDeliveryLine(bodies, 'event_bodies', 'body'))
    db.exec(
      `UPDATE app_state SET value = (SELECT json_group_array(json(CASE json_extract(value, '$.group') WHEN 'ship' THEN json_set(value, '$.group', NULL) ELSE value END)) FROM json_each(app_state.value)) WHERE key = 'autonomy-activity' AND instr(value, '"group":"ship"')`,
    )
  },
  // A message now earns one reply rather than a standing follow. The standing ones are cleared, except those a follow-up
  // still waits on, which end after that report.
  (db) => {
    const columns = db.prepare('PRAGMA table_info(thread_followers)').all() as { name: string }[]
    if (!columns.some((column) => column.name === 'once'))
      db.exec(
        'ALTER TABLE thread_followers ADD COLUMN once INTEGER NOT NULL DEFAULT 0; ALTER TABLE thread_followers ADD COLUMN asked_at INTEGER',
      )
    // A new profile has no follow-ups table any more; one upgraded from before has it already.
    db.exec(CHAT_FOLLOW_UPS_FIRST)
    db.exec(
      `DELETE FROM thread_followers WHERE NOT EXISTS (
         SELECT 1 FROM chat_follow_ups f, json_each(f.thread_ids) waited
         WHERE f.task_id = thread_followers.follower_task_id AND waited.value = thread_followers.target_task_id
           AND waited.value NOT IN (SELECT value FROM json_each(f.reported)));
       UPDATE thread_followers SET once = 1`,
    )
  },
  // Artifact cards in transcripts still named Ramu 1's kinds, which fails the whole history read in the same way.
  // Without a kind such a card opens as the Page its artifact was converted to.
  (db, path) => {
    dropOldArtifactKinds(db, 'agent_events', 'event')
    changeSavedBodies(path, (bodies) => dropOldArtifactKinds(bodies, 'event_bodies', 'body'))
  },
  // Follow-ups are gone: a thread's report wakes the thread that started or follows it by itself.
  (db) => db.exec('DROP TABLE IF EXISTS chat_follow_ups; DROP TABLE IF EXISTS chat_follow_ups_done'),
  // Public holiday lists are no longer fetched, so the saved ones go.
  (db) => db.exec("DELETE FROM app_state WHERE key LIKE 'holidays:%'"),
  // What every thread list asks of each transcript, looked up instead of read from every message and helper card.
  (db) => db.exec(LIST_LOOKUPS),
  // The Ramu account's sign-in token and backup key were written here in plain text beside their reference in the
  // credential store, which is where they are read from. The kept copy of a 1.x profile holds them too.
  (db, path) => {
    dropAccountSecrets(db)
    const copy = v1CopyOf(dirname(path))
    if (path === ':memory:' || !existsSync(copy)) return
    try {
      const kept = new DatabaseSync(copy)
      try {
        dropAccountSecrets(kept)
      } finally {
        kept.close()
      }
    } catch (error) {
      console.warn('Could not take the account secrets out of the kept 1.x copy:', error)
    }
  },
  // A cleared or rewound conversation numbers its events from the start again, while its learning reviews and recorded
  // changes kept the numbers of the removed ones, so they all showed under the newest message.
  (db) => db.exec(PLACES_AFTER_CLEAR),
  // The note left where a chat's older messages were deleted has the number of the last one, so the changes of that turn
  // were listed under it.
  (db) =>
    db.exec(`UPDATE change_reviews SET data = json_set(data, '$.startSeq', 0, '$.endSeq', 0)
      WHERE json_extract(data, '$.endSeq') > 0 AND json_extract(data, '$.endSeq') <= (
        SELECT MAX(e.seq) FROM agent_events e WHERE e.session_id = change_reviews.session_id
          AND json_extract(e.event, '$.kind') = 'user' AND json_extract(e.event, '$.from.title') = '${TRIM_MARKER_TITLE}')`),
  // The branches Ramu made, kept after their thread is gone: cleanup removes only these, whatever they are called.
  // Before, a name under the prefix in settings counted as Ramu's. `start_oid` is the commit Ramu made it on.
  (db) =>
    db.exec(`${CREATED_BRANCHES};
      INSERT OR IGNORE INTO created_branches (repo_id, name, start_oid, from_title)
        SELECT b.repo_id, b.task_branch, json_extract(a.value, '$'), b.task_branch GLOB 'ramu/*'
        FROM bindings b JOIN app_state a ON a.key = 'worktree-branch:' || b.task_id || ':' || b.repo_id
        WHERE b.mode = 'worktree' AND b.task_branch IS NOT NULL`),
  // A thread's model-written progress summary is gone. It never reached further than the thread's learning reviews, so
  // history cleanup, which also read it, goes by those alone.
  (db) =>
    db.exec(`DROP TABLE IF EXISTS session_checkpoints;
      DELETE FROM app_state WHERE key IN ('learning-checkpoint-times', 'learning-limit-refresh')`),
  // Finished tasks are no longer reviewed: reviews not made, failed or waiting end without a card. What reviews saved stays,
  // with its Undo, and so do agents' own skill fixes that wait for the person (`inUse`).
  (db) =>
    db.exec(`UPDATE learning_jobs SET data = json_set(data, '$.status', 'dismissed', '$.error', NULL)
        WHERE json_valid(data) AND json_extract(data, '$.status') IN ('queued', 'running', 'failed', 'pending')
        AND json_extract(data, '$.inUse') IS NULL;
      DELETE FROM app_state WHERE key = 'learning-review-times' OR key LIKE 'input-gate:learning:%'`),
  // A window reads the reviews of the threads it shows, one thread at a time.
  (db) => db.exec(REVIEWS_BY_THREAD),
]

/** Overwrites the values rather than only unlinking them, so they do not stay readable in the file's free space. */
function dropAccountSecrets(db: Db): void {
  const { secure_delete: before } = db.prepare('PRAGMA secure_delete').get() as { secure_delete: number }
  db.exec('PRAGMA secure_delete = ON')
  db.exec(
    "UPDATE app_state SET value = json_remove(value, '$.token') WHERE key IN ('account-session', 'account-backup-key') AND json_valid(value)",
  )
  db.exec(`PRAGMA secure_delete = ${before}`)
}

function dropOldArtifactKinds(db: Db, table: string, column: string): void {
  db.exec(
    `UPDATE ${table} SET ${column} = json_remove(${column}, '$.reference.kind') WHERE json_extract(${column}, '$.kind') = 'interactive' AND json_extract(${column}, '$.reference.kind') != 'doc'`,
  )
}

/** Changes the large events kept beside a profile (`agent/eventBodies.ts`), where any are. */
function changeSavedBodies(path: string, change: (bodies: Db) => void): void {
  if (!existsSync(bodiesPathOf(path))) return
  const bodies = new DatabaseSync(bodiesPathOf(path))
  try {
    // The file is there before its table while it is first made, and stays so if Ramu stopped just then.
    if (bodies.prepare("SELECT 1 FROM sqlite_master WHERE name = 'event_bodies'").get()) change(bodies)
  } finally {
    bodies.close()
  }
}

/** Takes the line to deliver out of every thread report saved in `column`, however deep it sits. */
function dropDeliveryLine(db: Db, table: string, column: string): void {
  const rows = db
    .prepare(
      `SELECT rowid AS id, ${column} AS json FROM ${table} WHERE (instr(${column}, '"delivery":"queued"') OR instr(${column}, '"on":"delivery"')) AND json_valid(${column})`,
    )
    .all() as { id: number; json: string }[]
  const update = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`)
  for (const row of rows) {
    let changed = false
    const value = JSON.parse(row.json, (_key, entry) => {
      if (entry?.kind !== 'thread-report') return entry
      if (entry.delivery === 'queued') {
        delete entry.delivery
        changed = true
      }
      if (entry.lifecycle?.waiting?.on === 'delivery') {
        delete entry.lifecycle.waiting
        changed = true
      }
      return entry
    })
    if (changed) update.run(JSON.stringify(value), row.id)
  }
}

/** The titles of Ramu's delivery messages that were queued without saying they were about landing. */
const DELIVERY_MESSAGE_TITLES = [
  'Delivery did not start',
  'Ship used all its rounds on {0}',
  'You undid the fix pushed to {0}',
  'A deploy failed',
  '{0} reached the finish line',
  '{0} is approved and its checks pass',
  '{0} is merged',
  '{0} was closed without merging',
  '{0} is being worked on',
  '{0} is waiting for review',
]

/** Takes delivery's messages out of the queues kept in `column`; an emptied queue is not left paused. */
function dropDeliveryMessages(db: Db, table: string, column: string): void {
  const stale = `(json_extract(value, '$.about') = 'landing' OR (json_extract(value, '$.from.kind') = 'ramu' AND json_extract(value, '$.from.title') IN (${DELIVERY_MESSAGE_TITLES.map(() => '?').join()})))`
  const kept = `SELECT json_group_array(json(value)) FROM json_each(${column}, '$.messages') WHERE ${stale} IS NOT TRUE`
  const queues = `json_extract(${column}, '$.kind') = 'queue'`
  db.prepare(
    `UPDATE ${table} SET ${column} = json_set(${column}, '$.messages', json((${kept}))) WHERE ${queues} AND EXISTS (SELECT 1 FROM json_each(${column}, '$.messages') WHERE ${stale})`,
  ).run(...DELIVERY_MESSAGE_TITLES, ...DELIVERY_MESSAGE_TITLES)
  db.exec(
    `UPDATE ${table} SET ${column} = json_set(${column}, '$.paused', json('false')) WHERE ${queues} AND json_array_length(${column}, '$.messages') = 0 AND json_extract(${column}, '$.paused')`,
  )
}

/**
 * Moves the built-in connectors out of the installed-plugin records into their own, and drops the rest: the other
 * plugins' records and the key indexes only they used. The MCP servers, skills and rules a plugin added stay as the
 * person's own, so nothing a thread uses disappears; the keys themselves stay in the credential store, unread.
 */
function keepConnectors(db: DatabaseSync) {
  const row = db.prepare("SELECT value FROM app_state WHERE key = 'plugins:v1'").get() as { value: string } | undefined
  let plugins: unknown[] = []
  try {
    const saved = row ? (JSON.parse(row.value) as { plugins?: unknown }) : null
    plugins = Array.isArray(saved?.plugins) ? saved.plugins : []
  } catch {
    // An unreadable record keeps nothing.
  }
  const drop = db.prepare("DELETE FROM app_state WHERE key LIKE 'plugin-credential:' || ? || ':%'")
  const connectors: unknown[] = []
  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'object') continue
    const entry = plugin as Record<string, unknown>
    const source = entry.source as { kind?: unknown } | undefined
    const parts = entry.parts as { skills?: unknown; mcp?: unknown } | undefined
    if (source?.kind === 'built-in' && typeof entry.name === 'string' && isBuiltInConnector(entry.name))
      connectors.push({
        id: entry.id,
        name: entry.name,
        enabled: entry.enabled !== false,
        installedAt: typeof entry.installedAt === 'number' ? entry.installedAt : Date.now(),
        // Written again from this version's definition at the next start.
        written: '',
        parts: {
          skills: Array.isArray(parts?.skills) ? parts.skills : [],
          mcp: parts?.mcp && typeof parts.mcp === 'object' ? parts.mcp : {},
        },
        ...(Array.isArray(entry.partsOff) ? { partsOff: entry.partsOff } : {}),
        credentials: entry.credentials && typeof entry.credentials === 'object' ? entry.credentials : {},
      })
    else if (typeof entry.id === 'string') drop.run(entry.id)
  }
  if (connectors.length)
    db.prepare("INSERT OR REPLACE INTO app_state (key, value) VALUES ('connectors:v1', ?)").run(
      JSON.stringify({ connectors }),
    )
  db.exec("DELETE FROM app_state WHERE key = 'plugins:v1'")
}
/** A step from one schema version to the next; `path` is the profile's file, whose folder holds its other data. */
type Migration = (db: DatabaseSync, path: string) => void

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
    archived_at INTEGER,
    archived_by TEXT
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

CREATE TABLE routines (id TEXT PRIMARY KEY, data TEXT NOT NULL, state TEXT NOT NULL, next_run_at INTEGER, created_at INTEGER NOT NULL);

CREATE TABLE routine_runs (id TEXT PRIMARY KEY, routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    due_at INTEGER NOT NULL, task_id TEXT, session_id TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    retry_at INTEGER, error TEXT, created_at INTEGER NOT NULL, term INTEGER NOT NULL DEFAULT 0, UNIQUE(routine_id, due_at));
CREATE TABLE routine_copies (
    id TEXT PRIMARY KEY, host_id TEXT NOT NULL, term INTEGER NOT NULL, data TEXT NOT NULL, received_at INTEGER NOT NULL,
    last_reached_at INTEGER NOT NULL
  );

CREATE TABLE thread_checkpoints (task_id TEXT PRIMARY KEY, host_id TEXT NOT NULL, device_id TEXT NOT NULL, data TEXT NOT NULL, received_at INTEGER NOT NULL);

${THREAD_FOLLOWERS}
${INTERRUPTED_TURNS}
${SUBMITTED_REQUESTS}

CREATE TABLE change_reviews (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, session_id TEXT, state TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, contents_removed_at INTEGER);

${CHANGE_REVIEW_SUMMARIES}

CREATE TABLE agent_recovery (session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE, queue_paused INTEGER NOT NULL DEFAULT 0);

CREATE TABLE memories (id TEXT PRIMARY KEY, project_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]',
    importance INTEGER NOT NULL DEFAULT 3, status TEXT NOT NULL DEFAULT 'active', archived_reason TEXT, source TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_used_at INTEGER, use_count INTEGER NOT NULL DEFAULT 0, expires_at INTEGER);

CREATE TABLE memory_events (id INTEGER PRIMARY KEY AUTOINCREMENT, memory_id TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT, before TEXT, at INTEGER NOT NULL);

CREATE TABLE managed_skills (id TEXT PRIMARY KEY, data TEXT NOT NULL);

CREATE TABLE skill_revisions (skill_id TEXT NOT NULL REFERENCES managed_skills(id) ON DELETE CASCADE, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(skill_id, revision));

CREATE TABLE learning_jobs (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE, seq INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE(session_id, seq));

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
CREATE TABLE own_work_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, purpose TEXT NOT NULL, provider TEXT NOT NULL,
    model TEXT NOT NULL, account_id TEXT NOT NULL, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER,
    cost REAL
  );
CREATE INDEX own_work_usage_by_time ON own_work_usage(at);
CREATE TABLE deleted_threads (
    task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, project_name TEXT, title TEXT NOT NULL, result TEXT,
    links TEXT NOT NULL DEFAULT '[]', deleted_at INTEGER NOT NULL
  );
CREATE INDEX deleted_threads_by_time ON deleted_threads(deleted_at);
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

CREATE INDEX routine_due ON routines(state, next_run_at);

CREATE INDEX run_queue ON routine_runs(status, retry_at);

CREATE INDEX reviews_by_session ON change_reviews(session_id, created_at);

CREATE INDEX reviews_by_time ON change_reviews(created_at);

${REVIEWS_BY_THREAD}

CREATE INDEX sessions_by_parent ON agent_sessions(parent_session_id);

${THREAD_LOOKUPS}

CREATE INDEX memories_by_scope ON memories(status, project_id);

CREATE INDEX memory_events_by_memory ON memory_events(memory_id, at);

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

${LIST_LOOKUPS}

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

${TURN_COSTS}

${CREATED_BRANCHES};

INSERT INTO projects (id, name, created_at) VALUES ('no-project', 'No project', 0);
`

export type Db = DatabaseSync

export function openDb(path: string, migrations: Migration[] = MIGRATIONS): Db {
  const db = openSchema(path, migrations)
  keepStatements(db)
  keepBodiesApart(db, path)
  return db
}

function openSchema(path: string, migrations: Migration[]): Db {
  const db = new DatabaseSync(path)
  // Only a file with no pages yet, before WAL writes its header, can take this without a VACUUM; older profiles are
  // converted once at a stop (`dbCompaction.ts`).
  if ((db.prepare('PRAGMA page_count').get() as { page_count: number }).page_count === 0)
    db.exec('PRAGMA auto_vacuum = INCREMENTAL')
  // In WAL a commit then waits for no flush to disk: a power loss can drop the last commits, never corrupt the file.
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = OFF; ${SORT_IN_MEMORY}`)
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
  const fromV1 = isV1Schema(version)
  if (version !== 0 && version < BASELINE && !fromV1)
    refuse(
      `${path} is from a Ramu older than ${V1_LAST_RELEASE}. Install Ramu ${V1_LAST_RELEASE} and open it once to update your data, then open this version again.`,
    )
  if (version === latest) {
    db.exec('PRAGMA foreign_keys = ON;')
    return db
  }
  // VACUUM cannot run inside the transaction, and the copy has to be of the profile as 1.x left it.
  if (fromV1 && path !== ':memory:') keepV1Copy(db, path)
  db.exec('BEGIN')
  try {
    if (version === 0) db.exec(SCHEMA)
    // The converter brings a 1.x profile to the 2.0 baseline; the migrations since then still have to run on it.
    else if (fromV1) {
      convertV1Profile(db, path)
      for (const migrate of migrations) migrate(db, path)
    } else for (const migrate of migrations.slice(version - BASELINE)) migrate(db, path)
    db.exec(`PRAGMA user_version = ${latest}`)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    db.close()
    throw err
  }
  db.exec('PRAGMA foreign_keys = ON;')
  return db
}
