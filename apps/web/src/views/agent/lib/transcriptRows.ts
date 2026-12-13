import type { ReactNode } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import type { Turn } from '../types'

/** One row of the transcript list. Keys start with the row's kind and a colon (`turn:12`, `steering:<id>`). */
export type TranscriptRow = { key: string; render: () => ReactNode }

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
 * Rows of one kind share a size estimate. A sent message keeps its row as it grows into a whole turn, so it has a
 * kind of its own: sharing one would start the next message sent at the height of those turns.
 */
export const rowType = (key: string) => (key.startsWith(SENT_ROW) || sentHere.has(key) ? key : key.split(':')[0]!)

/**
 * Where a saved position is looked for. A sent message's row that is no longer drawn is an earlier turn under its
 * other name, so it is looked for as that turn. `sent` maps each turn's name to the sent row it took over.
 */
export function savedAnchor(
  rows: readonly { key: string }[],
  anchor: TranscriptAnchor | undefined,
  sent: ReadonlyMap<string, string>,
): TranscriptAnchor | undefined {
  if (!anchor || rows.some((row) => row.key === anchor.key)) return anchor
  const turn = [...sent].find(([, key]) => key === anchor.key)?.[0]
  return turn ? { ...anchor, key: turn } : anchor
}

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
