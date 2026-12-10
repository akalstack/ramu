import { useLayoutEffect, useRef } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { turnFoldStep, type TurnMark } from '@ramu/shared/chat/openFolds'
import { foldTurn, newestTurnState, openTurn, rememberedRows } from '../lib/openRows'
import { turnRowKey } from '../lib/transcriptRows'
import type { TranscriptContext, Turn } from '../types'

/**
 * Folds the thread's turns as its newest one moves on (see `turnFoldStep`): the turn before a new one folds again, and a
 * running turn that stops opens. It works on the thread's remembered disclosures, so a turn whose row is not drawn
 * then is folded or opened all the same. Before paint, and the transcript holds what is being read in place.
 */
export function useTurnFolds(
  chat: string,
  turns: readonly Turn[],
  thread: Pick<TranscriptContext, 'working' | 'needsInput' | 'stopped'>,
  sequences: ReadonlyMap<AgentEvent, number>,
) {
  const newest = turns.at(-1)
  const key = newest && turnRowKey(newest, sequences)
  const state = newest && newestTurnState(newest, thread)
  const seen = useRef<{ chat: string; mark?: TurnMark }>({ chat })
  useLayoutEffect(() => {
    const mark = key !== undefined && state !== undefined ? { key, state } : undefined
    const before = seen.current.chat === chat ? seen.current.mark : undefined
    seen.current = { chat, mark }
    const step = turnFoldStep(before, mark)
    if (!step) return
    const target = 'fold' in step ? step.fold : step.open
    const turn = turns.find((candidate) => turnRowKey(candidate, sequences) === target)
    if (!turn) return
    const blocks = [...(turn.user ? [turn.user] : []), ...turn.items]
    if ('fold' in step) foldTurn(rememberedRows(chat), blocks, sequences)
    else openTurn(rememberedRows(chat), blocks, sequences)
  }, [chat, key, state, turns, sequences])
}
