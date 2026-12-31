// The one calm line that counts a chat's or a thread's threads, "2 working · 1 needs you", as the desktop words it. No
// React Native in here, so it is unit tested.
import type { ThreadBoardCount } from '@ramu/shared/chat/threadBoard'

export type SummaryTone = 'run' | 'need' | 'text2'

export interface SummaryPart {
  kind: ThreadBoardCount['group']
  text: string
  values: Record<string, number>
  tone: SummaryTone
  strong: boolean
}

/** Colour only what asks for the person or is at work; everything else stays quiet. */
const TONE: Record<ThreadBoardCount['group'], SummaryTone> = {
  'needs-you': 'need',
  working: 'run',
  waiting: 'text2',
  review: 'text2',
}

/** A chat's or a thread's threads, by the groups of the Threads list. */
export const boardSummary = (status: readonly ThreadBoardCount[]): SummaryPart[] =>
  status.map(({ group, text, values }) => ({
    kind: group,
    text,
    values,
    tone: TONE[group],
    strong: group === 'needs-you',
  }))
