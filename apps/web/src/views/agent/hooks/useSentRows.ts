import { useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { SENT_ROW, TURN_ROW } from '../lib/transcriptRows'

/** Kept while the app is open, so a reopened thread names its rows as the position saved in it does. */
const sentRows = new Map<string, Map<string, string>>()

/**
 * The turns that took over a sent message's row, each with that row's name. The host's copy of a message keeps the row
 * the message was sent in, so the list sees one row whose height it knows, instead of one removed and an unmeasured
 * one added at the height of an average turn, which flashed. Names never change while the thread is on screen.
 */
export function useSentRows(
  chat: string,
  echoes: ReadonlyMap<string, AgentEvent | null>,
  sequences: ReadonlyMap<AgentEvent, number>,
): ReadonlyMap<string, string> {
  const [rows] = useState(() => new Map(sentRows.get(chat)))
  // Read as the copy arrives, not after: the row has to have its name in the render that first draws it.
  for (const [id, event] of echoes) {
    const seq = event && sequences.get(event)
    if (seq === undefined || seq === null || rows.has(`${TURN_ROW}${seq}`)) continue
    rows.set(`${TURN_ROW}${seq}`, `${SENT_ROW}${id}`)
    sentRows.set(chat, new Map(rows))
  }
  return rows
}
