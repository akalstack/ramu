import type { AgentEvent, ChatGoal } from '@ramu/shared/types'
import type { Db } from '../db'
import { clipText } from '@ramu/shared/text'

/**
 * Completed compactions after which a main thread continues in a fresh provider session rather than compacting again.
 * Each compaction keeps a summary of the one before, so a long orchestrating thread drifts while its cached context
 * stays near the window on every turn (one reached 13 compactions and 570K cached tokens a turn). Four is past the point
 * where the summaries still carry the early work, and early enough that the thread never spends a day at that size.
 */
export const FRESH_SESSION_AFTER_COMPACTIONS = 4

/** About 16K tokens, at roughly four characters a token: the summary a continued session starts from. */
export const CONTINUATION_SUMMARY_CHARS = 64_000

/** The exchanges carried verbatim after the summary, so the next turn picks up mid-conversation. */
export const CONTINUATION_EXCHANGES = 3

/**
 * Completed compactions since the thread's provider session last started over with the conversation handed to it
 * (a fresh start, a rewind, a move, or a switch that carried everything): those are the ones the session has piled up.
 */
export function compactionsSinceFresh(events: readonly AgentEvent[]): number {
  let count = 0
  for (const event of events) {
    if (event.kind === 'settings' && event.handoff && event.handoffInfo?.mode === 'full') count = 0
    else if (event.kind === 'compaction' && event.state === 'completed') count++
  }
  return count
}

/** Whether a main thread's session has compacted enough times to continue fresh instead. */
export function freshContinuationDue(events: readonly AgentEvent[]): boolean {
  return compactionsSinceFresh(events) >= FRESH_SESSION_AFTER_COMPACTIONS
}

interface Section {
  title: string
  /** The most of the summary this section may take, before what earlier sections left over. */
  cap: number
  lines: string[]
}

/** What the continuation summary is built from. */
export interface ContinuationInput {
  taskId: string
  goal: ChatGoal | null
  /** The thread's events, oldest first. */
  events: readonly AgentEvent[]
  budget?: number
}

const ONE_LINE = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * The summary a continued session starts from, written from the record rather than by a model, so nothing is invented:
 * the goal, the threads this one started or follows that are still open (with ids and states), the follow-ups waiting
 * on them, the last compaction's summary (where the provider recorded one: the decisions so far), and the person's own
 * messages, newest kept first, as their standing instructions. Each part is bounded, and the whole fits `budget`.
 */
export function continuationSummary(db: Db, input: ContinuationInput): string {
  const budget = input.budget ?? CONTINUATION_SUMMARY_CHARS
  const sections: Section[] = [
    { title: 'Goal', cap: 2_000, lines: goalLines(input.goal) },
    { title: 'Open threads (thread_status with a threadId gives its full report)', cap: 10_000, lines: [] },
    { title: 'Follow-ups waiting', cap: 4_000, lines: followUpLines(db, input.taskId) },
    { title: 'Summary of the work so far, from the last compaction', cap: 24_000, lines: [] },
    { title: "The person's messages, oldest first: their decisions and standing instructions", cap: budget, lines: [] },
  ]
  sections[1]!.lines = threadLines(db, input.taskId)
  const compacted = input.events.findLast(
    (event): event is Extract<AgentEvent, { kind: 'compaction' }> =>
      event.kind === 'compaction' && event.state === 'completed' && !!event.summary?.length,
  )
  const summary = (compacted?.summary ?? [])
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n')
    .trim()
  if (summary) sections[3]!.lines = [summary]
  let left = budget
  const blocks: string[] = []
  for (const [index, section] of sections.entries()) {
    if (index === 4) {
      const words = personLines(input.events, Math.max(0, left - section.title.length - 2))
      if (words.length) blocks.push(`${section.title}:\n${words.join('\n')}`)
      break
    }
    if (!section.lines.length) continue
    const room = Math.min(section.cap, left)
    if (room < 200) continue
    const block = clipText(`${section.title}:\n${section.lines.join('\n')}`, room)
    blocks.push(block)
    left -= block.length + 2
  }
  return blocks.join('\n\n')
}

function goalLines(goal: ChatGoal | null): string[] {
  if (!goal || goal.closed) return []
  return [
    `${goal.status}: ${clipText(goal.objective, 1_500)}`,
    ...(goal.reason ? [`Last progress: ${clipText(ONE_LINE(goal.reason), 400)}`] : []),
  ]
}

/** Threads this one started or follows that are not done or archived, with the state of their latest session. */
function threadLines(db: Db, taskId: string): string[] {
  const rows = db
    .prepare(
      `SELECT t.id AS id, t.title AS title,
         (SELECT s.state FROM agent_sessions s WHERE s.task_id = t.id AND s.parent_session_id IS NULL
            ORDER BY s.created_at DESC LIMIT 1) AS state
       FROM tasks t
       WHERE t.status != 'archived' AND t.done_at IS NULL AND t.id IN (
         SELECT target_task_id FROM thread_links WHERE source_task_id = ?
         UNION SELECT target_task_id FROM thread_followers WHERE follower_task_id = ?)
       ORDER BY t.created_at LIMIT 200`,
    )
    .all(taskId, taskId) as { id: string; title: string; state: string | null }[]
  return rows.map(
    (row) => `- "${clipText(ONE_LINE(row.title), 120)}" (threadId ${row.id}): ${row.state ?? 'not started'}`,
  )
}

function followUpLines(db: Db, taskId: string): string[] {
  const rows = db
    .prepare('SELECT note, thread_ids, reported FROM chat_follow_ups WHERE task_id = ? ORDER BY created_at')
    .all(taskId) as { note: string; thread_ids: string; reported: string }[]
  return rows.map((row) => {
    const ids = JSON.parse(row.thread_ids) as string[]
    const reported = new Set(JSON.parse(row.reported) as string[])
    const waiting = ids.filter((id) => !reported.has(id))
    return `- Waits on ${waiting.join(', ') || 'nothing more'}: ${clipText(ONE_LINE(row.note), 600)}`
  })
}

/** The person's own messages, never another agent's or Ramu's, newest kept first within `room`, shown oldest first. */
function personLines(events: readonly AgentEvent[], room: number): string[] {
  const kept: string[] = []
  let used = 0
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.kind !== 'user' || event.from || event.agentId) continue
    const text = event.text.split('\n\n<ramu-context>')[0]!.trim()
    if (!text || text.startsWith('/')) continue
    const line = `- (event ${index + 1}) ${clipText(text, 2_000)}`
    if (used + line.length + 1 > room) break
    kept.unshift(line)
    used += line.length + 1
  }
  return kept
}
