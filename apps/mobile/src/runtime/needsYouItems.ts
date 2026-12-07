// Needs you's one count, so the tab's badge, the app icon, the home
// chat and the screen's own tab always say the same number. No React Native in here, so it is unit tested.
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { briefRows, type NeedsYouModel } from '@ramu/shared/needsYou'
import { needsYouCount, rowsByPlace, type NeedsYouPlace } from '@ramu/shared/needsYouOrder'

/**
 * How many things wait on the person: thread rows by group, live apps down, what pinned pages raised, due reminders and gone quiet items on `host`
 * (every host when null), and the threads held by cleanup and stranded on an offline host.
 */
export function needsYouItemCount(input: {
  model: Pick<NeedsYouModel, 'waiting' | 'failed' | 'pullRequests' | 'lowMemory' | 'quiet'>
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>
  host: string | null
  held: number
  stranded: number
}) {
  const groups = rowsByPlace(briefRows(input.model))
  // As the Live apps down and Reminders sections list them: every host's, or the picked host's.
  const notices = (kind: NeedsYouNotice['kind']) =>
    Object.entries(input.notices).reduce(
      (sum, [id, list]) =>
        !input.host || id === input.host ? sum + (list ?? []).filter((notice) => notice.kind === kind).length : sum,
      0,
    )
  const counts: Partial<Record<NeedsYouPlace, number>> = {
    questions: groups.questions.length,
    approvals: groups.approvals.length,
    held: input.held,
    stranded: input.stranded,
    incidents: notices('incident'),
    pages: notices('artifact'),
    failed: groups.failed.length,
    reviews: groups.reviews.length,
    other: groups.other.length,
    reminders: notices('reminder'),
    quiet: input.model.quiet.length,
  }
  return needsYouCount(counts)
}
