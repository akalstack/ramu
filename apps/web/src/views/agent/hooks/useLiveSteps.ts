import { useContext, useRef, useSyncExternalStore } from 'react'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { openNotesFrom, type StepKinds } from '@ramu/shared/chat/turnNotes'
import { summaryKey, type SequenceLookup } from '../lib/openRows'
import { TranscriptReader } from '../lib/readerPlace'

const silent = () => () => {}

/**
 * Whether a turn is drawn as at work, and where its open steps begin (`openNotesFrom`). While the reader is away from the
 * end both stay as last drawn, even once the turn is done, so nothing folds under them; it folds once they are back.
 */
export function useLiveSteps(finished: boolean) {
  const reader = useContext(TranscriptReader)
  const drawn = useRef<{ live: boolean; open?: string }>({ live: false })
  // Only a turn drawn at work hears it, so scrolling draws no other turn again.
  const read = () => !!reader?.away && drawn.current.live
  const away = useSyncExternalStore(reader?.subscribe ?? silent, read, read)
  const live = !finished || away
  drawn.current.live = live
  return {
    live,
    /** Where the open ones among the live `steps` begin. */
    openFrom(steps: readonly ChatBlock[], is: StepKinds<ChatBlock>, sequences: SequenceLookup) {
      const { open } = drawn.current
      const at = open === undefined ? 0 : steps.findIndex((block) => summaryKey(block, sequences) === open)
      const from = openNotesFrom(steps, is, away && at >= 0 ? at : undefined)
      drawn.current.open = from ? summaryKey(steps[from]!, sequences) : undefined
      return from
    },
  }
}
