import { drawsNothing } from './eventRows'
import { reportPlacesOf } from './reportPlaces'
import type { TranscriptItem } from './types'

type Reply = Extract<TranscriptItem, { kind: 'text' }>

/**
 * The replies that get their time and Copy, by the row they stand under: each turn's last reply, under the last row of
 * the turn, so what belongs to the reply comes before them, as on the desktop. From the end, one pass: a reply is its
 * turn's last when the next user or reply row after it starts a turn. A turn still running has none: its time and Copy
 * appear once it ends, not under each reply as the next step arrives. A message sent into a running turn (steered) does
 * not end it, so the reply before it gets none either.
 */
export function replyFooters(
  rows: readonly TranscriptItem[],
  items: readonly TranscriptItem[],
  running: boolean,
): ReadonlyMap<string, Reply> {
  const startsTurn = (row: TranscriptItem) => row.kind === 'user' && !row.steered
  const places = reportPlacesOf(items)
  const footers = new Map<string, Reply>()
  let nextIsUser = true
  // The last row drawn before what comes next: another turn, or a message sent into this one.
  let foot: string | undefined
  const settled = running ? rows.findLastIndex(startsTurn) : rows.length
  for (let index = Math.min(settled, rows.length) - 1; index >= 0; index--) {
    const row = rows[index]!
    if (startsTurn(row)) nextIsUser = true
    if (row.kind === 'user' && !drawsNothing(row, places)) foot = undefined
    else if (!drawsNothing(row, places)) foot ??= row.id
    if (row.kind === 'text') {
      // A turn that ended mid-work ends on a note, which is no answer to copy.
      if (nextIsUser && !row.quiet) footers.set(foot ?? row.id, row)
      nextIsUser = false
    }
  }
  return footers
}
