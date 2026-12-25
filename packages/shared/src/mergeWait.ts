import type { MergeWaitNote } from './types'

/**
 * Words for a merge Ramu holds until the checks pass, and for a merge the service refused. Each `text` is a catalog
 * sentence, so every surface says it in the person's language.
 */
export const MERGE_WAIT = {
  checks: 'Waiting for the checks to finish.',
  starting: 'Waiting for the checks to start.',
  cancelledCheck: 'Merge queued · {0} cancelled {1}. Run it again, and the merge goes ahead once every check passes.',
  noRunner:
    'Merge queued · {0} had no machine for {1}. Run it again, and the merge goes ahead once every check passes.',
  noResult: 'Merge queued · still no new result for {1}, which {0} never finished. Run it again, or cancel the merge.',
  review: 'Waiting for what the branch’s rules require, such as a review.',
  unreadable: 'Waiting until the checks can be read.',
  service: 'Waiting until the service says it can merge.',
  merged: 'Merged once the checks passed.',
  cancelled: 'Stopped waiting. Nothing was merged.',
  failing: 'Checks failed: {0}. Fix or re-run them, then try again.',
  conflicts: 'It has conflicts with its base branch. Resolve them, then try again.',
  behind: 'It is behind its base branch. Update the branch, then try again.',
  draft: 'It is a draft. Mark it ready for review, then try again.',
  closed: 'It was closed without merging.',
  moved: 'New commits arrived since you asked. Look them over, then merge again.',
  expired: 'Ramu stopped waiting after 7 days. Try again to keep waiting.',
  account: 'The account for this repository changed. Check it, then try again.',
  checkout: 'This thread’s checkout is gone. Merge from the pull request’s page.',
  permission: 'This account is not allowed to merge here.',
  method: 'This repository does not allow that merge method. Merge again and pick another.',
  protection: 'Branch protection is blocking it: required reviews or checks are missing.',
  queue: 'This branch merges through a queue. Add it to the queue on the service.',
  unreachable: 'The service could not be reached. Try again in a moment.',
  refused: 'The service refused the merge. Open the pull request to see why.',
} as const

/** A note with its values put in, for hosts' errors and for apps that show a plain sentence. */
export const mergeNoteText = (note: MergeWaitNote): string =>
  note.text.replace(/\{(\w+)\}/g, (whole, key: string) => note.values?.[key] ?? whole)

/**
 * A service's refusal of a merge, in plain words. `retry` is false when asking again cannot change the answer, so no
 * surface offers it.
 */
export function plainMergeRefusal(raw: string): { note: MergeWaitNote; retry: boolean } {
  const say = (text: string, retry = true) => ({ note: { text }, retry })
  // A sentence Ramu wrote itself passes through unchanged.
  if ((Object.values(MERGE_WAIT) as string[]).includes(raw)) return say(raw)
  if (/(merge commits|squash merg\w*|rebase merg\w*|merge method)\b.*\b(not allowed|disabled|disallowed)/i.test(raw))
    return say(MERGE_WAIT.method, false)
  if (/resource not accessible|permission|forbidden|\b403\b|must have (admin|write)|not authorized/i.test(raw))
    return say(MERGE_WAIT.permission, false)
  if (/merge queue/i.test(raw)) return say(MERGE_WAIT.queue, false)
  if (/protected branch|required status check|review is required|reviews? (is|are) required|rule violation/i.test(raw))
    return say(MERGE_WAIT.protection)
  if (/conflict|not mergeable/i.test(raw)) return say(MERGE_WAIT.conflicts)
  if (/\bdraft\b/i.test(raw)) return say(MERGE_WAIT.draft)
  if (/rate limit|timed? ?out|network|fetch failed|ECONN|ENOTFOUND|\b50[234]\b/i.test(raw))
    return say(MERGE_WAIT.unreachable)
  return say(MERGE_WAIT.refused)
}
