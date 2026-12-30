import { withoutEmails } from '@ramu/shared/providers/providers'
import { clipText } from '@ramu/shared/text'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import type { Db } from '../db'
import type { AgentService } from '../agent'
import { readSessionHelperSummary } from '../agent/helperSummaries'

export type ThreadOutcome = 'running' | 'needs-input' | 'completed' | 'failed' | 'interrupted' | 'cancelled'

/**
 * The latest thing that went wrong in a thread: a failed result, or (only when the thread failed) an error event. Other
 * agents read it, so it never says whose login the provider was on.
 */
function lastError(db: Db, sessionId: string, failed: boolean): string | null {
  const row = db
    .prepare(
      `SELECT event FROM agent_events WHERE session_id=? AND json_extract(event,'$.kind') IN (${failed ? "'result','error'" : "'result'"}) ORDER BY seq DESC LIMIT 1`,
    )
    .get(sessionId) as { event: string } | undefined
  if (!row) return null
  const event = JSON.parse(row.event) as { kind: string; isError?: boolean; text?: string; message?: string }
  const text = event.kind === 'error' ? event.message : event.isError ? event.text : null
  return text?.trim() ? clipText(withoutEmails(text).replace(/\s+/g, ' ').trim(), 300) : null
}

/**
 * What a thread's run has come to, from its final state and its last error, not from idleness alone. A thread that is
 * idle between goal continuations, while its helpers or awaited commands work, or because it waits for a usage limit
 * to reset, is still running.
 */
export function threadOutcome(
  db: Db,
  agents: AgentService,
  sessionId: string,
): { status: ThreadOutcome; error: string | null } {
  const session = agents.get(sessionId)
  // Recovery after a restart, or a turn Ramu is restarting: the work goes on.
  if (agents.isRecoveryPending(session.id) || agents.restarting?.(session.id)) return { status: 'running', error: null }
  if (session.state === 'needs-input') return { status: 'needs-input', error: null }
  // A run held at a usage limit is not done: it continues after the reset, or, with auto-resume off, stops there.
  // The limit's own error result must not read as a failure, so this comes before any error check.
  if (agents.providerWait?.(session.id)) {
    return agents.autoResumeOf(session.id)
      ? { status: 'running', error: null }
      : { status: 'interrupted', error: 'Usage limit reached. Auto-resume is off; open the thread to resume.' }
  }
  if (session.state === 'stopped') return { status: 'cancelled', error: null }
  // Every session reads as restored after a restart, but only a turn that was running then was interrupted. One that
  // had ended reads as it did before the restart, so a finished thread is never reported again as interrupted.
  if (session.state === 'restored' && interruptedByRestart(db, session.id))
    return { status: 'interrupted', error: startedWork(db, session.id) ? null : NOT_STARTED }
  if (session.state === 'failed')
    return { status: 'failed', error: lastError(db, session.id, true) ?? 'The agent failed.' }
  if (session.state !== 'idle' && session.state !== 'restored') return { status: 'running', error: null }
  const goal = agents.getGoal(session.id)
  if (goalContinues(goal)) return { status: 'running', error: null }
  // Held messages are not about to run: the last turn says how the thread stands.
  if (agents.queued(session.id).length && !agents.pausedMessages(session.id)) return { status: 'running', error: null }
  // A turn that ended while its sub-agents, or the background commands it said it waits on, still work is a pause, not
  // the end: the provider wakes it again with their results.
  if (readSessionHelperSummary(db, session.id).active > 0 || agents.commandWakes?.summary({ sessionId: session.id }))
    return { status: 'running', error: null }
  const result = lastResult(db, session.id)
  // A turn someone stopped ended there, whatever it had done: it did not finish.
  if (result && !result.isError && result.text === 'interrupted')
    return { status: 'interrupted', error: startedWork(db, session.id) ? null : NOT_STARTED }
  // The agent stopped on purpose and needs a person: a blocked goal, or one that used up its continuation turns.
  if (goal && ['blocked', 'turn-limit'].includes(goal.status))
    return { status: 'needs-input', error: goal.reason ? clipText(goal.reason, 300) : null }
  const error = lastError(db, session.id, false)
  return error ? { status: 'failed', error } : { status: 'completed', error: null }
}

/**
 * What a report says of a thread with a goal whose turn ended on a message saying work is still underway, with nothing
 * committed since it started: it stopped mid-work, so whoever started it does not take it as finished.
 */
export const MID_WORK =
  'It stopped mid-work: its last message says work is still underway (such as an install or a command it waits on) and it committed nothing. Send it a message with thread_message to continue.'

/** Phrases that end a message about work still underway, read from its last few sentences only. */
const UNDERWAY = [
  // "Installing dependencies now…", "Running the tests..."
  /(?:…|\.\.\.)\W*$/,
  // "Installing dependencies now.", but not "Nothing left to do now."
  /(?:^|[.!?]\s+)(?:i'm\s+|i am\s+)?(?!(?:no|some|every|any)thing\b)[a-z]+ing\b[^.!?]*\bnow\W*$/i,
  /\b(?:still running|in progress|underway|under way)\W*$/i,
  /\b(?:i'm|i am|now|still)\s+waiting\b/i,
  /\bwaiting (?:for|on) [^.!?]{0,60}\bto (?:finish|complete|end)\b/i,
  /\b(?:i'll|i will|let me|going to)\s+(?:now\s+)?(?:wait|check back|continue|report back|let you know|keep going)\b/i,
  /\bonce (?:it|this|that|they|the [\w-]+) (?:finish(?:es)?|complete[sd]?|(?:is|are) done)\b/i,
]

/**
 * Whether a thread's final message reads as work still in progress rather than a result: an ellipsis or "now" at its
 * end, or a promise to wait or continue in its closing lines. Only the tail counts, so a report that mentions waiting
 * earlier on and ends with its result is not caught.
 */
export function soundsMidWork(message: string): boolean {
  const tail = message
    .trim()
    .replace(/[`*_]+/g, '')
    .split(/\n+/)
    .filter((line) => line.trim())
    .slice(-2)
    .join(' ')
    .slice(-240)
  return !!tail && UNDERWAY.some((pattern) => pattern.test(tail))
}

/** What a thread that ended before it did anything says, so whoever started it sends its brief again. */
export const NOT_STARTED = 'It was interrupted before it started and did nothing. Send it a message to start it again.'

/** Whether a restart cut the session's last turn short; its recovery may still finish it. */
export function interruptedByRestart(db: Db, sessionId: string): boolean {
  return !!db.prepare('SELECT 1 FROM agent_interrupted_turns WHERE session_id = ?').get(sessionId)
}

/** Whether the thread's own agent has said or done anything yet: a reply or a tool call, not a helper's. */
export function startedWork(db: Db, sessionId: string): boolean {
  return !!db
    .prepare(
      "SELECT 1 FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') IN ('text', 'tool-use') AND json_extract(event, '$.agentId') IS NULL LIMIT 1",
    )
    .get(sessionId)
}

/** The thread's own agent's last turn result, if it has ended one. */
function lastResult(db: Db, sessionId: string): { isError?: boolean; text?: string } | null {
  const row = db
    .prepare(
      "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'result' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1",
    )
    .get(sessionId) as { event: string } | undefined
  return row ? (JSON.parse(row.event) as { isError?: boolean; text?: string }) : null
}

/**
 * How a turn that had already ended when the service restarted came out. Its thread reads as restored afterwards
 * whatever happened, so only its last result tells a success from a failure.
 */
export function endedTurnOutcome(db: Db, sessionId: string): { status: 'completed' | 'failed'; error: string | null } {
  const error = lastError(db, sessionId, false)
  return error ? { status: 'failed', error } : { status: 'completed', error: null }
}
