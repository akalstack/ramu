// The one calm line under a chat's title, "2 working · 1 needs you", as the desktop sidebar words it. No React Native in
// here, so it is unit tested.
import { startedSplit, type StartedCountPart, type StartedCounts } from '@ramu/shared/chat/startedThreads'

export type SummaryTone = 'run' | 'need' | 'text2'

/** Colour only what asks for the person or is at work; threads waiting their turn stay quiet. */
const TONE: Record<StartedCountPart['kind'], SummaryTone> = { 'needs-you': 'need', working: 'run', waiting: 'text2' }

export interface SummaryPart {
  kind: StartedCountPart['kind']
  text: string
  values: Record<string, number>
  tone: SummaryTone
  strong: boolean
}

/** The parts of the summary line with their tones. The chevron beside it never repeats their total. */
export function startedSummary(counts: StartedCounts): SummaryPart[] {
  return startedSplit(counts).map((part) => ({ ...part, tone: TONE[part.kind], strong: part.kind === 'needs-you' }))
}
