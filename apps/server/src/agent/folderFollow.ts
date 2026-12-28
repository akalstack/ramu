import type { AgentProvider, AgentSettings } from '@ramu/shared/types'
import type { Db } from '../db'
import { providerAdapter } from '../providers/adapters'
import { swapFolder } from '../workspace/ramuFolder'
import { accountEnvironment } from './projectSetup'

type CarrySession = (
  provider: AgentProvider,
  sessionId: string,
  from: string,
  to: string,
  env: NodeJS.ProcessEnv,
) => boolean

/**
 * Whether the provider resumes a session of `from` in `to`. One that keeps its sessions by folder (Claude Code) is
 * asked to carry the session along; the others are told the new folder as they resume (OpenCode moves its session
 * there), and say so if they cannot, as Grok Build does, which hands them the conversation instead.
 */
const carryByAdapter: CarrySession = (provider, sessionId, from, to, env) => {
  const follow = providerAdapter(provider).followFolder
  return follow ? follow(sessionId, from, to, env) : true
}

/**
 * Moves every record of a thread's sessions from the folder `from` to `to` (both with links resolved, as sessions keep
 * them): each session's working folder and the folders it reaches, its progress summaries, and its providers' saved
 * sessions. A saved session its provider cannot carry is dropped, so the next message hands that provider the
 * conversation, as after any lost session. Run with the sessions' processes closed.
 */
export function followSessionsToFolder(
  db: Db,
  taskId: string,
  from: string,
  to: string,
  carry: CarrySession = carryByAdapter,
): void {
  const swap = (path: string) => swapFolder(path, from, to)
  const sessions = db
    .prepare(
      'SELECT id, provider, cwd, additional_dirs, covers, provider_session_id, settings FROM agent_sessions WHERE task_id = ?',
    )
    .all(taskId) as {
    id: string
    provider: AgentProvider
    cwd: string
    additional_dirs: string
    covers: string
    provider_session_id: string | null
    settings: string
  }[]
  db.exec('BEGIN')
  try {
    for (const row of sessions) {
      db.prepare('UPDATE agent_sessions SET cwd = ?, additional_dirs = ?, covers = ? WHERE id = ?').run(
        swap(row.cwd),
        JSON.stringify((JSON.parse(row.additional_dirs) as string[]).map(swap)),
        JSON.stringify((JSON.parse(row.covers) as string[]).map(swap)),
        row.id,
      )
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  carrySavedSessions(db, sessions, from, to, carry)
}

type SavedSessions = {
  id: string
  provider: AgentProvider
  provider_session_id: string | null
  settings: string
}

/** A saved provider session that cannot go on in its thread's new folder. */
export interface LostSession {
  id: string
  provider: AgentProvider
  accountId: string
  providerSessionId: string
}

/** Takes the provider sessions saved for `sessions` along to the folder `to`, and drops those that cannot follow. */
export function carrySavedSessions(
  db: Db,
  sessions: readonly SavedSessions[],
  from: string,
  to: string,
  carry: CarrySession = carryByAdapter,
): void {
  for (const row of sessions) dropSavedSessions(db, copySavedSessions(db, row, from, to, carry))
}

/** Copies the provider sessions saved for one session to the folder `to`, changing no record; returns those it could not. */
export function copySavedSessions(
  db: Db,
  row: SavedSessions,
  from: string,
  to: string,
  carry: CarrySession = carryByAdapter,
): LostSession[] {
  const saved = db
    .prepare(
      'SELECT provider, account_id AS accountId, provider_session_id AS providerSessionId FROM session_provider_sessions WHERE session_id = ?',
    )
    .all(row.id) as { provider: AgentProvider; accountId: string; providerSessionId: string }[]
  const accountId = (JSON.parse(row.settings) as Partial<AgentSettings>).accountId ?? 'default'
  if (row.provider_session_id && !saved.some((entry) => entry.providerSessionId === row.provider_session_id))
    saved.push({ provider: row.provider, accountId, providerSessionId: row.provider_session_id })
  return saved.flatMap((entry) => {
    try {
      if (carry(entry.provider, entry.providerSessionId, from, to, accountEnvironment(entry.provider, entry.accountId)))
        return []
    } catch (error) {
      console.error(`Carrying ${entry.provider} session ${entry.providerSessionId} to ${to}:`, error)
    }
    return [{ id: row.id, ...entry }]
  })
}

/** Forgets provider sessions that could not follow, so the next message hands that provider the conversation. */
export function dropSavedSessions(db: Db, lost: readonly LostSession[]): void {
  for (const entry of lost) {
    db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ? AND provider = ? AND account_id = ?').run(
      entry.id,
      entry.provider,
      entry.accountId,
    )
    db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ? AND provider_session_id = ?').run(
      entry.id,
      entry.providerSessionId,
    )
  }
}

/** Every string in `value` with its mentions of the folder `from` naming `to`, as {@link swapPathsInText} does. */
export function swapPathsIn(value: unknown, from: string, to: string): unknown {
  if (typeof value === 'string') return swapPathsInText(value, from, to)
  if (Array.isArray(value)) return value.map((item) => swapPathsIn(item, from, to))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swapPathsIn(item, from, to)]))
  return value
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * `text` with each mention of the folder `from`, or a path in it, naming `to` instead. A mention ends at a path
 * separator, a quote, a bracket or the end of a line; a longer name that starts the same (`New chat 2` for
 * `New chat`) is another folder and stays.
 */
export function swapPathsInText(text: string, from: string, to: string): string {
  if (!text.includes(from)) return text
  return text.replace(new RegExp(`${escape(from)}(?=$|[\\\\/"'\`)\\]>,;\\n\\r])`, 'gm'), to)
}
