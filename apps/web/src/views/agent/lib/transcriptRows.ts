import type { ReactNode } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import type { Turn } from '../types'

/** One row of the transcript list. Keys start with the row's kind and a colon (`turn:12`, `steering:<id>`). */
export type TranscriptRow = {
  key: string
  render: () => ReactNode
  /** Nearly all of its foot is left to the status line right under it (`TURN_CLASS`). */
  openEnd?: boolean
}

/** The row at the top of the view and how far it is scrolled past, so a reopened thread shows the same lines. */
export type TranscriptAnchor = { key: string; offset: number }

export const TURN_ROW = 'turn:'
export const SENT_ROW = 'pending-submission:'
/** A message's row from the moment it is sent, on every device and however often the thread is read again. */
const MESSAGE_ROW = 'turn:message:'

/** Rows of messages sent from this window while it has been open; see `rowType`. */
const sentHere = new Set<string>()

export function sentRowKey(messageId: string): string {
  const key = `${MESSAGE_ROW}${messageId}`
  sentHere.add(key)
  return key
}

/**
 * A turn's row is named by the id of the message that began it, else by its first event's sequence on the host, never
 * by its place in the thread. Places shift when earlier history loads or the thread is read again, and renamed rows
 * lose their measured heights, so the view jumped.
 */
export function turnRowKey(turn: Pick<Turn, 'key' | 'user' | 'items'>, sequences: ReadonlyMap<AgentEvent, number>) {
  const first = turn.user ?? turn.items[0]
  if (turn.user?.kind === 'event' && turn.user.event.kind === 'user' && turn.user.event.messageId)
    return `${MESSAGE_ROW}${turn.user.event.messageId}`
  const event = first?.kind === 'tools' ? first.tools[0] : first?.event
  const seq = event && sequences.get(event)
  return seq === undefined ? `${TURN_ROW}at:${turn.key}` : `${TURN_ROW}${seq}`
}

/**
 * The rows with the turn's status line at their end. The line keeps its place while there is nothing to say: a turn that
 * ends with a message queued reads idle until that message starts the next one, and a line that left and came back moved
 * the whole chat down and up. It gets whether the row above left its foot to it: after one that did not, it takes no room of
 * its own, so the chat is as tall while a turn runs as once it has ended. A thread with nothing to draw keeps none, so it still reads as empty.
 */
export function withStatusRow(
  rows: TranscriptRow[],
  status: ((openEnd: boolean) => ReactNode) | null,
  idle: (openEnd: boolean) => ReactNode,
): TranscriptRow[] {
  if (!status && !rows.length) return rows
  const openEnd = !!rows.at(-1)?.openEnd
  return [...rows, { key: 'status:', render: () => (status ?? idle)(openEnd) }]
}

/**
 * Rows of one kind share a size estimate. A sent message keeps its row as it grows into a whole turn, so it has a
 * kind of its own: sharing one would start the next message sent at the height of those turns.
 */
export const rowType = (key: string) => (key.startsWith(SENT_ROW) || sentHere.has(key) ? key : key.split(':')[0]!)

/** Where a transcript opens: at its end, or at the row the reader left it on. */
export type TranscriptOpening = { end: true } | { end: false; index: number; viewOffset: number }

/**
 * A thread left at the end, or never opened, opens at the end. One left higher up opens on the row it was left on.
 * When that row is an earlier turn the page no longer draws, the earliest drawn turn is the nearest place to it; any
 * other row that is gone was a message on its way, near the end.
 */
export function transcriptOpening(
  rows: readonly { key: string }[],
  left: { stick: boolean; anchor?: TranscriptAnchor } | undefined,
): TranscriptOpening {
  if (!left || left.stick || !left.anchor) return { end: true }
  const { key, offset } = left.anchor
  const index = rows.findIndex((row) => row.key === key)
  if (index >= 0) return { end: false, index, viewOffset: -offset }
  return key.startsWith(TURN_ROW) ? { end: false, index: 0, viewOffset: 0 } : { end: true }
}
