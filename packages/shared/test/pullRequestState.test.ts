import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import { indonesian } from '../src/locales/id'
import {
  PULL_REQUEST_BADGE,
  PULL_REQUEST_GLYPH_TONE,
  PULL_REQUEST_STATUS_TONE,
  pullRequestChecksChip,
  pullRequestRowMark,
  pullRequestRowText,
  pullRequestNextStep,
  pullRequestStageBadge,
  pullRequestStatusOf,
  taskPullRequestState,
} from '../src/pullRequestState'
import {
  PULL_REQUEST_REVIEW_STAGE_LABEL,
  PULL_REQUEST_STAGE_LABEL,
  pullRequestStage,
  type PullRequestLocalState,
} from '../src/pullRequests'
import { AVATAR_STACK_MAX, avatarInitials, avatarStack, pullRequestPeople } from '../src/pullRequestPeople'
import type { PullRequestReviewStage, PullRequestStage, PullRequestSummary, TaskPullRequest } from '../src/types'

const pr = (extra: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 7,
  title: 'Add CSV export',
  url: 'https://example.com/pull/7',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'feat/csv',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: null,
  mergeable: 'unknown',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 1000,
  ...extra,
})

const CAUSES = Object.keys(PULL_REQUEST_BADGE) as (keyof typeof PULL_REQUEST_BADGE)[]
const STAGES = Object.keys(PULL_REQUEST_STAGE_LABEL) as PullRequestStage[]

const statusOf = (extra: Partial<PullRequestSummary> = {}, local: PullRequestLocalState = {}, stacked = false) => {
  const summary = pr(extra)
  return pullRequestStatusOf({ pr: summary, stage: pullRequestStage(summary, local), stacked })
}
/** The status and the words it is said in. */
const said = (...args: Parameters<typeof statusOf>) => {
  const { key, badge } = statusOf(...args)
  return [key, translate('en', badge.label, badge.values)]
}
const reviewed = (extra: Partial<PullRequestSummary['viewerReview'] & object> = {}) => ({
  verdict: 'comment' as const,
  current: true,
  reviewedAt: 2_000,
  ...extra,
})

describe('the colours of a status', () => {
  it('means one thing per colour, whoever is looking', () => {
    expect(PULL_REQUEST_STATUS_TONE).toEqual({
      'needs-review': 'warn',
      'replies-ready': 'warn',
      'needs-changes': 'warn',
      conflicts: 'bad',
      'checks-failed': 'bad',
      ready: 'ok',
      waiting: 'muted',
      draft: 'muted',
      merged: 'accent',
      closed: 'muted',
    })
    expect(statusOf({ checks: 'failure' }).badge.tone).toBe('bad')
    expect(statusOf({ checks: 'failure', group: 'other' }).badge.tone).toBe('bad')
    expect(PULL_REQUEST_GLYPH_TONE).toEqual({ open: 'ok', draft: 'muted', merged: 'accent', closed: 'muted' })
  })

  it('says every status in words with an Indonesian translation', () => {
    const labels = [
      ...CAUSES.map((cause) => PULL_REQUEST_BADGE[cause].label),
      ...Object.values(PULL_REQUEST_REVIEW_STAGE_LABEL),
      '1 new reply',
      '1 conversation to resolve',
    ]
    for (const label of labels) expect(indonesian[label], label).toBeTruthy()
  })
})

describe('the one status of a pull request', () => {
  it('is only its end once it is merged or closed', () => {
    for (const state of ['merged', 'closed'] as const) {
      expect(statusOf({ state, checks: 'failure', mergeable: 'conflicts' }, { draftsReady: true }).key).toBe(state)
    }
  })

  it('names what breaks it first when several things are wrong', () => {
    const wrong = { mergeable: 'conflicts', checks: 'failure', reviewDecision: 'changes-requested' } as const
    expect(said(wrong)).toEqual(['conflicts', 'Has conflicts'])
    expect(said({ ...wrong, mergeable: 'clean' })).toEqual(['checks-failed', 'Checks failed'])
    expect(said({ ...wrong, mergeable: 'clean', checks: 'success' })).toEqual(['needs-changes', 'Changes requested'])
    // Drafted replies are one press from done, so they come before the breakage.
    expect(said(wrong, { draftsReady: true })).toEqual(['replies-ready', 'Replies ready'])
    expect(said(wrong, { agentWorking: true })).toEqual(['waiting', 'Agent working'])
  })

  it('does not call an approved pull request ready while conversations are open', () => {
    const approved = { reviewDecision: 'approved', checks: 'success', mergeable: 'clean' } as const
    expect(said(approved)).toEqual(['ready', 'Ready to merge'])
    expect(said({ ...approved, openThreads: 2 })).toEqual(['needs-changes', '2 conversations to resolve'])
    expect(said({ ...approved, openThreads: 1 })).toEqual(['needs-changes', '1 conversation to resolve'])
    expect(said({ ...approved, openThreads: 2, group: 'other' })).toEqual(['waiting', 'Waiting on author'])
  })

  it('waits on the author once you answered without approving and nothing is new', () => {
    const asked = { group: 'review', reviewDecision: 'review-required', author: 'bo' } as const
    expect(said(asked)).toEqual(['needs-review', 'Review requested'])
    expect(said({ ...asked, viewerReview: reviewed() })).toEqual(['waiting', 'Waiting on author'])
    expect(
      said({ ...asked, reviewDecision: 'changes-requested', viewerReview: reviewed({ verdict: 'request-changes' }) }),
    ).toEqual(['waiting', 'Waiting on author'])
    // An approval asks nothing of the author: another reviewer, or the merge, is next.
    const approving = { ...asked, viewerReview: reviewed({ verdict: 'approve' }) }
    expect(said(approving)).toEqual(['waiting', 'Waiting on review'])
    expect(said({ ...approving, reviewDecision: 'approved' })).toEqual(['ready', 'Ready to merge'])
  })

  it('needs your review again when something is new, and says what', () => {
    const asked = { group: 'review', reviewDecision: 'review-required', author: 'bo' } as const
    const again = (extra: Parameters<typeof reviewed>[0]) => said({ ...asked, viewerReview: reviewed(extra) })
    expect(again({ reRequestedAt: 3_000 })).toEqual(['needs-review', 'Re-review requested'])
    expect(again({ latestCommitAt: 3_000 })).toEqual(['needs-review', 'New commits'])
    expect(again({ latestReplyAt: 3_000, replyCount: 1 })).toEqual(['needs-review', '1 new reply'])
    expect(again({ latestReplyAt: 3_000, replyCount: 3 })).toEqual(['needs-review', '3 new replies'])
  })

  it('waits on review only while one is required or someone asked has not answered', () => {
    expect(said({ reviewDecision: 'review-required' })).toEqual(['waiting', 'Waiting on review'])
    expect(said({ requestedReviewers: ['bo'] })).toEqual(['waiting', 'Waiting on review'])
    expect(said({ requestedReviewers: ['bo'], approvedBy: ['cy'] })).toEqual(['ready', 'Ready to merge'])
    expect(said()).toEqual(['ready', 'Ready to merge'])
  })

  it('keeps a draft a draft, except where its author has something to fix', () => {
    expect(said({ draft: true, checks: 'pending' })).toEqual(['draft', 'Draft'])
    expect(said({ draft: true, openThreads: 2 })).toEqual(['draft', 'Draft'])
    expect(said({ draft: true, checks: 'failure' })).toEqual(['checks-failed', 'Checks failed'])
    expect(said({ draft: true, checks: 'failure', group: 'other' })).toEqual(['draft', 'Draft'])
  })

  it('says what else holds an approved pull request', () => {
    const approved = { reviewDecision: 'approved' } as const
    expect(said({ ...approved, checks: 'pending' })).toEqual(['waiting', 'Checks running'])
    expect(statusOf({ ...approved, checks: 'pending' }).badge.running).toBe(true)
    expect(said({ ...approved, mergeable: 'behind' })).toEqual(['needs-changes', 'Behind its base branch'])
    expect(said({ ...approved, mergeable: 'behind', group: 'other' })).toEqual(['waiting', 'Waiting on author'])
    expect(said({ ...approved, mergeable: 'blocked' })).toEqual(['waiting', 'Blocked'])
    expect(said({ ...approved, merging: 'queued' })).toEqual(['waiting', 'In the merge queue'])
    expect(said({ ...approved, merging: 'auto' })).toEqual(['waiting', 'Auto-merge on'])
    expect(said(approved, {}, true)).toEqual(['waiting', 'Waiting on stack'])
  })

  it('offers the next step its status asks for', () => {
    const step = (extra: Partial<PullRequestSummary>, local: PullRequestLocalState = {}) => {
      const summary = pr(extra)
      return pullRequestNextStep({ pr: summary, stage: pullRequestStage(summary, local) })
    }
    expect(step({ reviewDecision: 'approved' })).toBe('merge')
    expect(step({ checks: 'failure' })).toBe('fix-checks')
    expect(step({ mergeable: 'conflicts' })).toBe('resolve-conflicts')
    expect(step({ reviewDecision: 'changes-requested' })).toBe('address-comments')
    expect(step({ reviewDecision: 'approved', openThreads: 2 })).toBe('address-comments')
    expect(step({ mergeable: 'behind' })).toBe('update-branch')
    expect(step({ draft: true })).toBe('mark-ready')
    expect(step({ checks: 'pending' })).toBe('wait-checks')
    expect(step({ reviewDecision: 'review-required' })).toBe('wait-review')
    expect(step({}, { draftsReady: true })).toBe('send-replies')
    expect(step({}, { agentWorking: true })).toBe('wait-agent')
    expect(step({ state: 'merged' })).toBe('none')
    const other = { group: 'other', author: 'bo' } as const
    expect(step({ ...other, checks: 'failure' })).toBe('review')
    expect(step({ ...other, checks: 'failure', viewerReview: reviewed() })).toBe('wait-author')
    expect(step({ ...other, reviewDecision: 'review-required' })).toBe('review')
    expect(step({ ...other, reviewDecision: 'changes-requested' })).toBe('wait-author')
    expect(step({ ...other, draft: true })).toBe('none')
    expect(step({ ...other, group: 'review' })).toBe('review')
  })
})

describe('a pull request known only by its stage', () => {
  it('reads in the words of its stage', () => {
    for (const stage of STAGES) {
      expect(pullRequestStageBadge(stage).label, stage).toBe(PULL_REQUEST_STAGE_LABEL[stage])
    }
  })

  it('reads a stage a newer host names, which this app does not know, as an open pull request', () => {
    expect(pullRequestStageBadge('in-review-queue' as PullRequestStage).key).toBe('open')
  })

  it('reads the same on a thread as on the list row of the same pull request', () => {
    const fields = pr({ checks: 'failure', reviewDecision: 'review-required' })
    const stage = pullRequestStage(fields)
    expect(taskPullRequestState({ stage, role: 'author' })).toEqual(pullRequestStatusOf({ pr: fields, stage }).badge)
    const waiting = { approvals: 0, from: [], codeOwner: false, conversations: 2, changesBy: [], queue: false }
    const talked = pr({ reviewDecision: 'approved', openThreads: 2 })
    expect(taskPullRequestState({ stage: 'review-required', role: 'author', waiting })).toEqual(
      pullRequestStatusOf({ pr: talked, stage: pullRequestStage(talked) }).badge,
    )
  })

  it('reads the person’s review stage on a thread reviewing someone else’s pull request', () => {
    for (const reviewStage of Object.keys(PULL_REQUEST_REVIEW_STAGE_LABEL) as PullRequestReviewStage[]) {
      expect(taskPullRequestState({ stage: 'review-required', role: 'reviewer', reviewStage })).toMatchObject({
        key: `review:${reviewStage}`,
        label: PULL_REQUEST_REVIEW_STAGE_LABEL[reviewStage],
      })
    }
    // Once it is merged its end says it, not the review.
    expect(taskPullRequestState({ stage: 'merged', role: 'reviewer', reviewStage: 'approved' }).key).toBe('merged')
    expect(taskPullRequestState({ stage: 'changes-requested', role: 'reviewer' }).label).toBe('Waiting on author')
  })
})

describe('the people at the top of a pull request', () => {
  it('lists the author first, then each assignee once, with pictures where the service gave them', () => {
    expect(
      pullRequestPeople({
        author: 'ana',
        authorAvatarUrl: 'https://avatars.githubusercontent.com/u/1',
        assignees: [{ login: 'Ana' }, { login: 'bo', avatarUrl: 'https://avatars.githubusercontent.com/u/2' }],
      }),
    ).toEqual([
      { login: 'ana', avatarUrl: 'https://avatars.githubusercontent.com/u/1', role: 'author' },
      { login: 'bo', avatarUrl: 'https://avatars.githubusercontent.com/u/2', role: 'assignee' },
    ])
  })

  it('works with an older host that sends no pictures or assignees', () => {
    expect(pullRequestPeople({ author: 'ana' })).toEqual([{ login: 'ana', role: 'author' }])
    expect(pullRequestPeople({ author: null })).toEqual([])
  })

  it('shows three faces, then folds the rest into +N', () => {
    expect(AVATAR_STACK_MAX).toBe(3)
    expect(avatarStack(['a', 'b', 'c'])).toEqual({ shown: ['a', 'b', 'c'], extra: 0 })
    expect(avatarStack(['a', 'b', 'c', 'd', 'e'])).toEqual({ shown: ['a', 'b', 'c'], extra: 2 })
  })

  it('falls back to initials when there is no picture', () => {
    expect(avatarInitials('ana-maria')).toBe('AM')
    expect(avatarInitials('dependabot[bot]')).toBe('D')
    expect(avatarInitials('Élodie Durand')).toBe('ÉD')
    expect(avatarInitials('')).toBe('?')
    expect(avatarInitials(null)).toBe('?')
  })
})

describe('pull request checks chip', () => {
  it('maps open pull request check states to the Pull requests list labels and tones', () => {
    expect(pullRequestChecksChip({ state: 'open', checks: 'pending' })).toEqual({
      state: 'pending',
      label: 'Checks running',
      tone: 'muted',
    })
    expect(pullRequestChecksChip({ state: 'open', checks: 'success' })).toEqual({
      state: 'success',
      label: 'Checks passed',
      tone: 'ok',
    })
    expect(pullRequestChecksChip({ state: 'open', checks: 'failure' })).toEqual({
      state: 'failure',
      label: 'Checks failed',
      tone: 'bad',
    })
  })

  it('hides the chip when merged, closed, or when checks are absent (older hosts)', () => {
    expect(pullRequestChecksChip({ state: 'merged', checks: 'success' })).toBeNull()
    expect(pullRequestChecksChip({ state: 'closed', checks: 'failure' })).toBeNull()
    expect(pullRequestChecksChip({ state: 'open' })).toBeNull()
    expect(pullRequestChecksChip(null)).toBeNull()
    expect(pullRequestChecksChip(undefined)).toBeNull()
  })
})

describe('the one mark in a thread row', () => {
  const row = (more: Partial<TaskPullRequest>) =>
    ({ number: 165, state: 'open', stage: 'review-required', checks: null, ...more }) as TaskPullRequest
  const say = (key: string) => key
  it('is a different shape for checks that passed, failed and run, each with its words', () => {
    const marks = (['success', 'failure', 'pending'] as const).map((checks) => pullRequestRowMark(row({ checks }))!)
    expect(marks.map(({ icon, tone, running }) => [icon, tone, running])).toEqual([
      ['approved', 'ok', false],
      ['failed', 'bad', false],
      ['running', 'muted', true],
    ])
    expect(pullRequestRowMark(row({ checks: 'failure', checksCancelled: true }))).toMatchObject({
      label: 'Checks cancelled',
      icon: 'blocked',
      tone: 'muted',
    })
    expect(pullRequestRowText(row({ checks: 'success' }), say)).toMatch(/ · Checks passed$/)
    // Said once where the stage already says it.
    expect(pullRequestRowText(row({ checks: 'failure', stage: 'checks-failing' }), say)).toBe('Checks failed')
  })
  it('gives way to what matters more, and is left out where the shape says it all', () => {
    expect(pullRequestRowMark(row({ checks: 'success', stage: 'conflicts' }))?.icon).toBe('conflict')
    expect(pullRequestRowMark(row({ checks: 'success', stage: 'ready' }))?.icon).toBe('ready')
    expect(pullRequestRowMark(row({ checks: 'failure', stage: 'merged', state: 'merged' }))).toBeNull()
    expect(pullRequestRowMark(row({ stage: 'draft' }))).toBeNull()
  })
})
