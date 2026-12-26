import type { TranscriptItem } from './types'

/**
 * The replies that get their time and Copy: each turn's last one. From the end, one pass: a reply is its turn's last when
 * the next user or reply row after it starts a turn. A turn still running has none: its time and Copy
 * appear once it ends, not under each reply as the next step arrives. A message sent into a running turn (steered) does
 * not end it, so the reply before it gets none either.
 */
export function replyFooters(rows: readonly TranscriptItem[], running: boolean): string[] {
  const startsTurn = (row: TranscriptItem) => row.kind === 'user' && !row.steered
  const footers: string[] = []
  let nextIsUser = true
  const settled = running ? rows.findLastIndex(startsTurn) : rows.length
  for (let index = Math.min(settled, rows.length) - 1; index >= 0; index--) {
    const row = rows[index]!
    if (startsTurn(row)) nextIsUser = true
    else if (row.kind === 'text' && !row.step) {
      // A turn that ended mid-work ends on a note, which is no answer to copy.
      if (nextIsUser && !row.quiet && !row.unfinished) footers.push(row.id)
      nextIsUser = false
    }
  }
  return footers
}
