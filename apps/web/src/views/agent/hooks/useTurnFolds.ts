import { useLayoutEffect, useRef } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { foldTurn, rememberedRows } from '../lib/openRows'
import { turnRowKey } from '../lib/transcriptRows'
import type { Turn } from '../types'

/**
 * Folds the turn before a new one again, with whatever the person opened inside it. A turn that ends, however it ends,
 * folds by itself (`TranscriptTurn`). It works on the thread's remembered disclosures, so a turn whose row is not drawn
 * then is folded all the same. Before paint, and the transcript holds what is being read in place.
 */
export function useTurnFolds(chat: string, turns: readonly Turn[], sequences: ReadonlyMap<AgentEvent, number>) {
  const newest = turns.at(-1)
  const key = newest && turnRowKey(newest, sequences)
  const seen = useRef<{ chat: string; key?: string }>({ chat })
  useLayoutEffect(() => {
    const before = seen.current.chat === chat ? seen.current.key : undefined
    seen.current = { chat, key }
    if (before === undefined || key === undefined || before === key) return
    const turn = turns.find((candidate) => turnRowKey(candidate, sequences) === before)
    if (turn) foldTurn(rememberedRows(chat), [...(turn.user ? [turn.user] : []), ...turn.items], sequences)
  }, [chat, key, turns, sequences])
}
