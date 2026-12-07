import { checkAction, type ActionScope, type OutwardAction } from '@ramu/shared/outwardActions'
import type { Db } from '../db'

/** How many of the person's latest messages in a thread the action check reads. */
const REQUESTS = 300

/**
 * What an outward action in this thread is checked against: the person's own messages (never the agent's text, tool
 * output or anything it read, which a prompt injection could have written) and the folder the thread works in.
 */
export function actionScope(db: Db, sessionId: string, folder?: string): ActionScope {
  const rows = db
    .prepare(
      "SELECT json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' ORDER BY seq DESC LIMIT ?",
    )
    .all(sessionId, REQUESTS) as { text: string | null }[]
  return { requests: rows.flatMap((row) => (row.text ? [row.text] : [])), ...(folder ? { folder } : {}) }
}

/** The described action with the thread's checks added. */
export function checkedOutward(
  db: Db,
  sessionId: string,
  folder: string | undefined,
  action: Omit<OutwardAction, 'flags'>,
): OutwardAction {
  return { ...action, flags: checkAction(action, actionScope(db, sessionId, folder)) }
}

/** The card's one line for a remembered destination, as Settings lists it. */
export function destinationLabel(action: Pick<OutwardAction, 'kind' | 'destination' | 'recipients'>): string {
  return [action.kind, action.destination, ...(action.recipients.length ? [action.recipients.join(', ')] : [])]
    .join(' · ')
    .slice(0, 2000)
}
