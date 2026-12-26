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
 * asked to carry the session along; one that finds a session by its id alone (Codex, OpenCode, Cursor, ACP agents)
 * resumes it with the new folder, and says so if it cannot, which hands it the conversation instead.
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
      const checkpoint = db.prepare('SELECT data FROM session_checkpoints WHERE session_id = ?').get(row.id) as
        { data: string } | undefined
      if (checkpoint)
        db.prepare('UPDATE session_checkpoints SET data = ? WHERE session_id = ?').run(
          JSON.stringify(swapPathsIn(JSON.parse(checkpoint.data), from, to)),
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

/** Takes the provider sessions saved for `sessions` along to the folder `to`, and drops those that cannot follow. */
export function carrySavedSessions(
  db: Db,
  sessions: readonly { id: string; provider: AgentProvider; provider_session_id: string | null; settings: string }[],
  from: string,
  to: string,
  carry: CarrySession = carryByAdapter,
): void {
  for (const row of sessions) {
    const saved = db
      .prepare(
        'SELECT provider, account_id AS accountId, provider_session_id AS providerSessionId FROM session_provider_sessions WHERE session_id = ?',
      )
      .all(row.id) as { provider: AgentProvider; accountId: string; providerSessionId: string }[]
    const accountId = (JSON.parse(row.settings) as Partial<AgentSettings>).accountId ?? 'default'
    if (row.provider_session_id && !saved.some((entry) => entry.providerSessionId === row.provider_session_id))
      saved.push({ provider: row.provider, accountId, providerSessionId: row.provider_session_id })
    for (const entry of saved) {
      let carried = false
      try {
        carried = carry(
          entry.provider,
          entry.providerSessionId,
          from,
          to,
          accountEnvironment(entry.provider, entry.accountId),
        )
      } catch (error) {
        console.error(`Carrying ${entry.provider} session ${entry.providerSessionId} to ${to}:`, error)
      }
      if (carried) continue
      db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ? AND provider = ? AND account_id = ?').run(
        row.id,
        entry.provider,
        entry.accountId,
      )
      db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ? AND provider_session_id = ?').run(
        row.id,
        entry.providerSessionId,
      )
    }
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
