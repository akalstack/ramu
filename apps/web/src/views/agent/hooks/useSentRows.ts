import { useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { sentId, type PendingSubmission } from '../lib/pendingSubmission'
import { sentRowKey, TURN_ROW } from '../lib/transcriptRows'

/** Kept while the app is open, so a reopened thread names its rows as the position saved in it does. */
const sentRows = new Map<string, Map<string, string>>()

/**
 * The turns of an older host that took over a sent message's row, each with that row's name. Its messages carry no id to
 * name the row by, yet its copy of a message must keep the row the message was sent in, so the list sees one row whose height it knows, instead of one removed and an unmeasured
 * one added at the height of an average turn, which flashed. Names never change while the thread is on screen.
 */
export function useSentRows(
  chat: string,
  sends: readonly PendingSubmission[],
  echoes: ReadonlyMap<string, AgentEvent | null>,
  sequences: ReadonlyMap<AgentEvent, number>,
): ReadonlyMap<string, string> {
  const [rows] = useState(() => new Map(sentRows.get(chat)))
  // Read as the copy arrives, not after: the row has to have its name in the render that first draws it.
  for (const [id, event] of echoes) {
    if (event?.kind === 'user' && event.messageId) continue
    const seq = event && sequences.get(event)
    if (seq === undefined || seq === null || rows.has(`${TURN_ROW}${seq}`)) continue
    const sent = sends.find((item) => item.id === id)
    rows.set(`${TURN_ROW}${seq}`, sentRowKey(sent ? sentId(sent) : id))
    sentRows.set(chat, new Map(rows))
  }
  return rows
}
