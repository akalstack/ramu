import { useContext, useRef, useSyncExternalStore } from 'react'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import type { AgentEvent } from '@ramu/shared/types'
import { noteRows, runningNotes, type StepKinds } from '@ramu/shared/chat/turnNotes'
import { summaryKey, type SequenceLookup } from '../lib/openRows'
import { TranscriptReader } from '../lib/readerPlace'

const silent = () => () => {}

/**
 * Whether a turn is drawn as at work, and where its open steps begin (`runningNotes`). While the reader is away from the
 * end both stay as last drawn, even once the turn is done, so nothing folds under them; it folds once they are back.
 */
export function useLiveSteps(finished: boolean) {
  const reader = useContext(TranscriptReader)
  const drawn = useRef<{ live: boolean; open?: string; rows?: ReadonlySet<string> }>({ live: false })
  // Only a turn drawn at work hears it, so scrolling draws no other turn again.
  const read = () => !!reader?.away && drawn.current.live
  const away = useSyncExternalStore(reader?.subscribe ?? silent, read, read)
  const live = !finished || away
  drawn.current.live = live
  return {
    live,
    /** The notes of the turn's `parts` that read as rows of its work (`noteRows`). */
    rows(
      parts: readonly (readonly ChatBlock[])[],
      is: StepKinds<ChatBlock>,
      sequences: SequenceLookup,
    ): Set<AgentEvent> {
      const { rows: before } = drawn.current
      const held = away && before ? (block: ChatBlock) => before.has(summaryKey(block, sequences)) : undefined
      const rows = parts.flatMap((items) => [...noteRows(items, is, held)])
      drawn.current.rows = new Set(rows.map((block) => summaryKey(block, sequences)))
      return new Set(rows.flatMap((block) => (block.kind === 'event' ? [block.event] : [])))
    },
    /** The notes among the live `steps`, in order. */
    notes(steps: readonly ChatBlock[], is: StepKinds<ChatBlock>, sequences: SequenceLookup) {
      const { open } = drawn.current
      const at = open === undefined ? 0 : steps.findIndex((block) => summaryKey(block, sequences) === open)
      const notes = runningNotes(steps, is, away && at >= 0 ? at : undefined)
      drawn.current.open = notes.from ? summaryKey(steps[notes.from]!, sequences) : undefined
      return notes
    },
  }
}
