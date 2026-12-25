// The one calm line that counts a thread's or a chat's threads, "2 working · 1 needs you", as the desktop words it. No
// React Native in here, so it is unit tested.
import { startedSplit, type StartedCountPart, type StartedCounts } from '@ramu/shared/chat/startedThreads'
import type { ThreadBoardCount } from '@ramu/shared/chat/threadBoard'

export type SummaryTone = 'run' | 'need' | 'text2'

type PartKind = StartedCountPart['kind'] | ThreadBoardCount['group']

/** Colour only what asks for the person or is at work; everything else stays quiet. */
const toneOf = (kind: PartKind): SummaryTone => (kind === 'needs-you' ? 'need' : kind === 'working' ? 'run' : 'text2')

export interface SummaryPart {
  kind: PartKind
  text: string
  values: Record<string, number>
  tone: SummaryTone
  strong: boolean
}

const partOf = (kind: PartKind, { text, values }: { text: string; values: Record<string, number> }): SummaryPart => ({
  kind,
  text,
  values,
  tone: toneOf(kind),
  strong: kind === 'needs-you',
})

/** The threads a thread started, by how they stand. */
export const startedSummary = (counts: StartedCounts): SummaryPart[] =>
  startedSplit(counts).map((part) => partOf(part.kind, part))

/** A chat's threads, by the groups of its Threads list. */
export const boardSummary = (status: readonly ThreadBoardCount[]): SummaryPart[] =>
  status.map((part) => partOf(part.group, part))
