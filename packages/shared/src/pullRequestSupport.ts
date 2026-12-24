import { FORGE_NAMES } from './pullRequests'
import type {
  ForgeService,
  PullRequestCapability,
  PullRequestReaction,
  PullRequestThreadStatus,
  ReviewVerdict,
} from './types'

const ALL: Record<PullRequestCapability, true> = {
  comment: true,
  reply: true,
  'line-comment': true,
  suggestion: true,
  approve: true,
  'approve-with-suggestions': true,
  'request-changes': true,
  reject: true,
  'withdraw-review': true,
  resolve: true,
  unresolve: true,
  'thread-status': true,
  'edit-comment': true,
  'delete-comment': true,
  reactions: true,
  reviewers: true,
  're-request-review': true,
  'remove-reviewers': true,
  labels: true,
  assignees: true,
  draft: true,
  'auto-merge': true,
  'rerun-checks': true,
  'base-branch': true,
  milestone: true,
}

/**
 * What each hosting service's API lets Ramu do with a pull request. Agents' tools refuse what is missing in words, and
 * the Pull requests page shows only the buttons that work, so the two never disagree.
 */
export const PULL_REQUEST_SUPPORT: Record<ForgeService, Record<PullRequestCapability, boolean>> = {
  // Thread statuses beyond resolved, and votes between approving and waiting, are Azure DevOps's own.
  github: { ...ALL, 'approve-with-suggestions': false, reject: false, 'thread-status': false },
  // GitLab and Bitbucket keep a reviewer who already answered on the list, and their API asks nobody a second time.
  gitlab: {
    ...ALL,
    'approve-with-suggestions': false,
    reject: false,
    'thread-status': false,
    're-request-review': false,
  },
  bitbucket: {
    ...ALL,
    'approve-with-suggestions': false,
    reject: false,
    suggestion: false,
    're-request-review': false,
    'thread-status': false,
    reactions: false,
    labels: false,
    assignees: false,
    'auto-merge': false,
    milestone: false,
  },
  azure: { ...ALL, assignees: false, milestone: false },
}

/** The reactions a service offers; Azure DevOps has only likes. */
export const PULL_REQUEST_REACTIONS: Record<ForgeService, PullRequestReaction[]> = {
  github: ['thumbs-up', 'thumbs-down', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes'],
  gitlab: ['thumbs-up', 'thumbs-down', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes'],
  bitbucket: [],
  azure: ['thumbs-up'],
}

const MISSING: Record<PullRequestCapability, string> = {
  comment: 'comments on pull requests',
  reply: 'replies in review threads',
  'line-comment': 'line comments',
  suggestion: 'suggested changes',
  approve: 'approvals',
  'approve-with-suggestions': '“approve with suggestions” vote',
  'request-changes': '“request changes” verdict',
  reject: '“reject” vote',
  'withdraw-review': 'a way to take back a review',
  resolve: 'resolving threads',
  unresolve: 'reopening resolved threads',
  'thread-status': 'thread statuses besides resolved',
  'edit-comment': 'editing comments',
  'delete-comment': 'deleting comments',
  reactions: 'reactions',
  reviewers: 'reviewers',
  're-request-review': 'a way to ask a reviewer again',
  'remove-reviewers': 'removing reviewers',
  labels: 'labels',
  assignees: 'assignees',
  draft: 'draft pull requests',
  'auto-merge': 'merging automatically when checks pass',
  'rerun-checks': 'a way to run checks again',
  'base-branch': 'changing the base branch',
  milestone: 'milestones',
}

export const supportsPullRequest = (service: ForgeService, capability: PullRequestCapability) =>
  PULL_REQUEST_SUPPORT[service][capability]

/** The sentence an agent repeats when a service lacks something, such as "Bitbucket has no labels." */
export const unsupportedPullRequestText = (service: ForgeService, capability: PullRequestCapability) =>
  `${FORGE_NAMES[service]} has no ${MISSING[capability]}.`

/** The capability a review verdict needs; a plain comment needs none beyond commenting. */
export const VERDICT_CAPABILITY: Record<Exclude<ReviewVerdict, 'comment'>, PullRequestCapability> = {
  approve: 'approve',
  'approve-with-suggestions': 'approve-with-suggestions',
  'request-changes': 'request-changes',
  reject: 'reject',
}

/** The service's refusal of a verdict it has no such thing for, before anything posts; null when it has. */
export function unsupportedVerdictText(service: ForgeService, verdict: ReviewVerdict): string | null {
  if (verdict === 'comment') return null
  const capability = VERDICT_CAPABILITY[verdict]
  return supportsPullRequest(service, capability) ? null : unsupportedPullRequestText(service, capability)
}

const VERDICT_COPY: Record<ReviewVerdict, { label: string; help: string }> = {
  comment: { label: 'Comment', help: 'Submit general feedback without explicit approval.' },
  approve: { label: 'Approve', help: 'Submit feedback and approve merging these changes.' },
  'approve-with-suggestions': {
    label: 'Approve with suggestions',
    help: 'Approve, and leave suggestions the author may take or leave.',
  },
  'request-changes': { label: 'Request changes', help: 'Submit feedback that must be addressed before merging.' },
  reject: { label: 'Reject', help: 'Vote against merging these changes.' },
}

/**
 * A verdict in the service's own words, untranslated, for the apps to pass through their translation helper. Azure
 * DevOps calls a request for changes "Wait for author".
 */
export function reviewVerdictCopy(service: ForgeService, verdict: ReviewVerdict): { label: string; help: string } {
  if (service === 'azure' && verdict === 'request-changes')
    return { label: 'Wait for author', help: 'Vote that the author has changes to make before this merges.' }
  return VERDICT_COPY[verdict]
}

/** The action that takes the person's own verdict back, in the service's words; untranslated like the verdicts. */
export function withdrawReviewLabel(service: ForgeService, verdict: ReviewVerdict): string {
  if (service === 'azure') return 'Reset your vote'
  return verdict === 'approve' ? 'Take back your approval' : 'Take back your change request'
}

/** Whether the person can take back the review they sent: a verdict that is still on record where the service can. */
export const canWithdrawReview = (
  service: ForgeService,
  own: boolean,
  review: { verdict: ReviewVerdict } | undefined,
): boolean => !own && !!review && review.verdict !== 'comment' && supportsPullRequest(service, 'withdraw-review')

/**
 * The statuses a thread can be given, untranslated: resolve and reopen everywhere that can, and Azure DevOps's own
 * closing statuses there. Empty where the service cannot resolve threads.
 */
export function threadStatusChoices(
  service: ForgeService,
  resolved: boolean,
): { status: PullRequestThreadStatus; label: string }[] {
  if (resolved) return supportsPullRequest(service, 'unresolve') ? [{ status: 'active', label: 'Reopen' }] : []
  if (!supportsPullRequest(service, 'resolve')) return []
  return [
    { status: 'resolved', label: 'Resolve' },
    ...(supportsPullRequest(service, 'thread-status')
      ? [
          { status: 'wont-fix' as const, label: 'Won’t fix' },
          { status: 'by-design' as const, label: 'By design' },
          { status: 'closed' as const, label: 'Closed' },
        ]
      : []),
  ]
}
