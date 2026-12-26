import { partAfter } from '@ramu/shared/chat/turnContinuations'
import { splitTurns } from './turns'
import type { TranscriptItem } from './types'

/** The host's number of an item's event, which its id carries (`event-42`); undefined where the provider named the item. */
export function seqOf(item: TranscriptItem): number | undefined {
  if ((item.kind === 'user' || item.kind === 'text') && item.seq !== undefined) return item.seq
  const seq = /^event-(\d+)/.exec(item.id)?.[1]
  return seq === undefined ? undefined : Number(seq)
}

/** A row's id with those of everything folded into it. */
function idsOf(row: TranscriptItem): string[] {
  if (row.kind === 'summary') return [row.id, ...row.items.flatMap(idsOf)]
  if (row.kind === 'tools') return [row.id, ...row.entries.map((entry) => entry.id)]
  return [row.id]
}

export interface TurnPlaces {
  /** The thread's turns, each with its items and its events' numbers, for the rules both apps share. */
  turns: { key: number; items: readonly TranscriptItem[]; sequences: number[] }[]
  /**
   * The row that what ended at event `end` of turn `key` goes before, as on the desktop: the next message steered into
   * that turn, else the first row of the next turn. Null at the end of the conversation.
   */
  before(key: number, end: number): number | null
}

/**
 * Where a record of finished work (its changes, what it did with memory) goes among `rows`, which were folded from
 * `items`. The turn is found among the items, since a folded row no longer says which events it holds.
 */
export function turnPlaces(items: readonly TranscriptItem[], rows: readonly TranscriptItem[]): TurnPlaces {
  const { turns } = splitTurns(items)
  let rowsById: Map<string, number> | undefined
  const rowOf = (item: TranscriptItem) => {
    rowsById ??= new Map(rows.flatMap((row, at) => idsOf(row).map((id) => [id, at] as const)))
    return rowsById.get(item.id)
  }
  return {
    turns: turns.map((turn, key) => ({ key, items: turn, sequences: turn.flatMap((item) => seqOf(item) ?? []) })),
    before(key, end) {
      const steers = turns[key]!.filter((item, at) => at > 0 && item.kind === 'user' && item.steered)
      const steer = steers[partAfter(steers.map(seqOf), end)]
      const at = steer && rowOf(steer)
      if (at !== undefined) return at
      for (const turn of turns.slice(key + 1)) {
        const first = turn.reduce((least, item) => Math.min(least, rowOf(item) ?? Infinity), Infinity)
        if (first !== Infinity) return first
      }
      return null
    },
  }
}

/** `rows` with each of `placed` (by the row it goes before, null for the end) put in, in the order given. */
export function insertRows(
  rows: readonly TranscriptItem[],
  placed: ReadonlyMap<number | null, readonly TranscriptItem[]>,
): TranscriptItem[] {
  return [...rows.flatMap((row, at) => [...(placed.get(at) ?? []), row]), ...(placed.get(null) ?? [])]
}
