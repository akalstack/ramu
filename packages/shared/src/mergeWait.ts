import type {
  MergeHold,
  MergeHoldReason,
  MergeWait,
  MergeMethod,
  MergeWaitNote,
  MissingReview,
  PullRequestAction,
  PullRequestSummary,
} from './types'
import type { PullRequestMergeOffer } from './pullRequests'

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
  reviewFrom: 'Waiting for a review from {0}.',
  reviewRequired: 'The branch’s rules require a review.',
  reviewRequiredFrom: 'The branch’s rules require a review. Waiting for {0}.',
  changes: 'A reviewer requested changes.',
  unreadable: 'Waiting until the checks can be read.',
  service: 'Waiting until the service says it can merge.',
  merged: 'Merged once the checks passed.',
  mergedNow: 'Merged.',
  cancelled: 'Stopped waiting. Nothing was merged.',
  failing: 'Checks failed: {0}. Fix or re-run them, then try again.',
  conflicts: 'It has conflicts with its base branch. Resolve them, then try again.',
  behind: 'It is behind its base branch. Update the branch, then try again.',
  draft: 'It is a draft. Mark it ready for review, then try again.',
  closed: 'It was closed without merging.',
  moved: 'New commits arrived since you asked. Look them over, then merge again.',
  // What a merge on hold says of itself. The checks' names are the values, the first one alone in {0}.
  holdFailed: '{0} failed',
  holdFailedMore: '{0} and {1} more failed',
  holdNoResult: '{0} was cancelled or never ran',
  holdNoResultMore: '{0} and {1} more were cancelled or never ran',
  holdConflicts: 'It has conflicts with its base branch',
  holdBehind: 'It is behind its base branch',
  holdDraft: 'It is still a draft',
  holdAccount: 'The account for this repository changed',
  holdPermission: 'This account is not allowed to merge here',
  holdMoved: 'New commits arrived since you asked',
  notOnlyReview: 'More than a review holds it now. Nothing was merged.',
  turnedOff: 'Merging by itself was turned off on the service.',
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

/** Why an account cannot merge without the review its branch requires. */
export const REVIEW_REFUSED = {
  permission: 'This account may not merge past the branch’s rules.',
  unknown: 'The service did not say whether this account may merge past the branch’s rules.',
  otherRules: 'The branch also has rules Ramu cannot check, so only the service can merge past the review.',
  gitlab: 'A required approval can be bypassed only on GitLab’s own page, where a security policy allows it.',
  bitbucket: 'Bitbucket does not let an account merge past a required approval.',
  queue: 'This branch merges through a queue, which asks for the review too.',
} as const

/** Blockers GitHub and Azure DevOps share, where they tell a missing review from the rest. */
export const RULE_BLOCKERS = {
  other: 'Another rule of the branch is not met yet.',
  comments: 'Its comments must be resolved first.',
} as const

/** What a merge that only lacks a review waits for. A rule is named only where the service said there is one. */
export function missingReviewNote({ from, required }: Pick<MissingReview, 'from' | 'required'>): MergeWaitNote {
  if (!from.length) return { text: MERGE_WAIT.reviewRequired }
  return {
    text: required ? MERGE_WAIT.reviewRequiredFrom : MERGE_WAIT.reviewFrom,
    values: { '0': from.join(', ') },
  }
}

export const MERGE_WITHOUT_REVIEW = 'Merge without review'

/** What the service said of the rules, beside the wait for someone who was asked anyway. */
export const REVIEW_OPTIONAL = 'Review is optional'

/** How a pull request stands when its merge is offered. */
interface MergeStanding {
  offer: PullRequestMergeOffer
  /** Absent where the caller cannot say. */
  checks?: PullRequestSummary['checks']
  missing: MissingReview | undefined
}

/**
 * What leaving the merge to happen by itself waits for, as the words of that choice; null when nothing is left to wait
 * for. Checks that are done are never named, and a check that has not started yet looks like no check at all.
 */
export function mergeLaterChoice({ offer, checks, missing }: MergeStanding): string | null {
  if (missing) return 'Merge once it is reviewed'
  if (checks === 'pending' || !checks) return 'Merge once checks pass'
  return offer === 'when-ready' ? 'Merge once it can' : null
}

/**
 * Whether that choice starts on. A review the rules want is waited for; one that somebody was only asked for is the
 * person's to wait for or not, so merging without it is the first thing offered.
 */
export const mergesLater = ({ offer, missing }: MergeStanding): boolean =>
  missing ? !!(missing.required || missing.refused) : offer === 'when-ready'

/** What is asked once before merging without a review: who has not given it, and where it merges to. */
export function mergeWithoutReviewQuestion({ from, base }: Pick<MissingReview, 'from' | 'base'>): MergeWaitNote {
  if (!from.length) return { text: 'It still needs a review. Merge into {0} anyway?', values: { '0': base } }
  return {
    text:
      from.length === 1
        ? '{0} hasn’t reviewed this. Merge into {1} anyway?'
        : '{0} haven’t reviewed this. Merge into {1} anyway?',
    values: { '0': from.join(', '), '1': base },
  }
}

/** What the person's yes sends: a merge of the commit the review was missing for, and of no later one. */
export const mergeWithoutReviewAction = (
  { head }: Pick<MissingReview, 'head'>,
  method: MergeMethod,
  deleteBranch: boolean,
): PullRequestAction => ({ kind: 'merge', method, deleteBranch, head, withoutReview: true })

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

const HOLD_TEXT = {
  conflicts: MERGE_WAIT.holdConflicts,
  behind: MERGE_WAIT.holdBehind,
  draft: MERGE_WAIT.holdDraft,
  account: MERGE_WAIT.holdAccount,
  permission: MERGE_WAIT.holdPermission,
  moved: MERGE_WAIT.holdMoved,
} as const

/** The same where no check is named, such as on a thread's row. */
export const MERGE_HOLD_REASONS: Record<MergeHoldReason, string> = {
  ...HOLD_TEXT,
  checks: 'Checks failed',
  'no-result': 'Checks never ran',
}

/** Why a merge is on hold, in one line. The checks that never gave a verdict keep the longer note the host wrote. */
export function mergeHoldNote({ reason, checks = [] }: Pick<MergeHold, 'reason' | 'checks'>): MergeWaitNote {
  if (reason !== 'checks' && reason !== 'no-result') return { text: HOLD_TEXT[reason] }
  const [first, ...more] = checks
  const [one, several] =
    reason === 'checks'
      ? [MERGE_WAIT.holdFailed, MERGE_WAIT.holdFailedMore]
      : [MERGE_WAIT.holdNoResult, MERGE_WAIT.holdNoResultMore]
  return {
    text: more.length ? several : one,
    values: { '0': first?.name ?? '', ...(more.length ? { '1': String(more.length) } : {}) },
  }
}

/** A step a merge on hold offers. `merge-again` is the new yes someone else's new commits need. */
export type MergeHoldStep =
  | 'open-thread'
  | 'fix'
  | 'rerun'
  | 'resolve-conflicts'
  | 'update-branch'
  | 'mark-ready'
  | 'open-accounts'
  | 'merge-again'

export const MERGE_HOLD_STEP_LABELS: Record<MergeHoldStep, string> = {
  'open-thread': 'Open thread',
  fix: 'Fix in thread',
  rerun: 'Re-run failed checks',
  'resolve-conflicts': 'Resolve conflicts',
  'update-branch': 'Update branch',
  'mark-ready': 'Mark ready',
  'open-accounts': 'Open hosting accounts',
  'merge-again': 'Merge the new commits too',
}

/**
 * The one step that fits a merge on hold, and at most one more. While a thread works on it nothing is asked of the
 * person, so it only opens; what only the author of someone else's pull request can change offers nothing.
 */
export function mergeHoldSteps({ reason, worker, others }: MergeHold): {
  main?: MergeHoldStep
  second?: MergeHoldStep
} {
  if (worker) return { second: 'open-thread' }
  switch (reason) {
    case 'checks':
      return others ? { main: 'rerun' } : { main: 'fix', second: 'rerun' }
    case 'no-result':
      return { main: 'rerun' }
    case 'conflicts':
      return others ? {} : { main: 'resolve-conflicts' }
    case 'behind':
      return others ? {} : { main: 'update-branch' }
    case 'draft':
      return others ? {} : { main: 'mark-ready' }
    case 'account':
    case 'permission':
      return { main: 'open-accounts' }
    case 'moved':
      return { main: 'merge-again' }
  }
}

/** A merge that still waits, with something in its way. */
export const onHold = (wait: MergeWait | null | undefined): MergeHold | null =>
  (wait?.state === 'waiting' && wait.hold) || null

/** Only reviewers hold it, also where merging without them is not offered. */
const forReview = (wait: MergeWait) => !!wait.missingReview || wait.note.text === MERGE_WAIT.reviewFrom

/** The state of a held merge in a word or two: the same card goes from waiting to on hold, merging and merged. */
export function mergeWaitLabel(wait: MergeWait): { text: string; tone: 'good' | 'warn' | 'bad' | 'muted' } {
  if (wait.state === 'merged') return { text: 'Merged', tone: 'good' }
  if (wait.state === 'failed') return { text: 'Failed', tone: 'bad' }
  if (wait.state === 'cancelled') return { text: 'Dismissed', tone: 'muted' }
  if (wait.hold) return { text: 'On hold', tone: 'warn' }
  if (wait.note.text === MERGE_WAIT.service) return { text: 'Merging', tone: 'muted' }
  if (forReview(wait) || wait.note.text === MERGE_WAIT.review) return { text: 'Waiting for review', tone: 'muted' }
  if (wait.note.text === MERGE_WAIT.changes) return { text: 'Changes requested', tone: 'muted' }
  return { text: 'Waiting for checks', tone: 'muted' }
}

/** Who merges it and when, and whether this computer has to stay on for it. */
export function mergeWaitLead(wait: MergeWait): string {
  const service = wait.by === 'service'
  if (forReview(wait))
    return service ? 'The hosting service merges once it is reviewed' : 'Ramu merges once it is reviewed'
  // The checks are done by the time a merge waits for either of these.
  if (wait.note.text === MERGE_WAIT.review || wait.note.text === MERGE_WAIT.changes)
    return service ? 'The hosting service merges once that is settled' : 'Ramu merges once that is settled'
  return service ? 'The hosting service merges when the checks pass' : 'Ramu merges when the checks pass'
}

const HELD_STEPS: readonly string[] = ['fix-checks', 'resolve-conflicts', 'update-branch', 'mark-ready']

/** Whether a pull request page's own next step is already offered where its waiting merge shows. */
export const offeredByMergeWait = (step: string, wait: MergeWait) =>
  step === 'merge' || (!!wait.hold && HELD_STEPS.includes(step))
