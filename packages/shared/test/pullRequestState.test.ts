import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import { indonesian } from '../src/locales/id'
import {
  PULL_REQUEST_BADGE,
  PULL_REQUEST_BADGE_PRIORITY,
  PULL_REQUEST_DIMENSION_ORDER,
  PULL_REQUEST_GLYPH_TONE,
  PULL_REQUEST_STAGE_RANK,
  pullRequestBadgeSummary,
  pullRequestBadges,
  pullRequestStageBadge,
  pullRequestStateOf,
  taskPullRequestState,
  type PullRequestBadge,
} from '../src/pullRequestState'
import { PULL_REQUEST_REVIEW_STAGE_LABEL, PULL_REQUEST_STAGE_LABEL } from '../src/pullRequests'
import { AVATAR_STACK_MAX, avatarInitials, avatarStack, pullRequestPeople } from '../src/pullRequestPeople'
import type { PullRequestReviewStage, PullRequestStage, PullRequestSummary } from '../src/types'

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

const keys = (badges: PullRequestBadge[]) => badges.map((badge) => badge.key)
const STAGES = Object.keys(PULL_REQUEST_STAGE_LABEL) as PullRequestStage[]

describe('pull request badges', () => {
  it('names, marks and colours each badge one way, as the hosting services colour them', () => {
    expect(PULL_REQUEST_BADGE.open).toMatchObject({ label: 'Open', tone: 'ok', dimension: 'lifecycle' })
    expect(PULL_REQUEST_BADGE.draft).toMatchObject({ label: 'Draft', tone: 'muted' })
    expect(PULL_REQUEST_BADGE.merged).toMatchObject({ label: 'Merged', tone: 'accent' })
    expect(PULL_REQUEST_BADGE.closed).toMatchObject({ label: 'Closed', tone: 'bad' })
    expect(PULL_REQUEST_BADGE['checks-running']).toMatchObject({ label: 'Checks running', tone: 'warn' })
    expect(PULL_REQUEST_BADGE['checks-failed']).toMatchObject({ label: 'Checks failed', tone: 'bad' })
    expect(PULL_REQUEST_BADGE['checks-passed']).toMatchObject({ label: 'Checks passed', tone: 'ok' })
    expect(PULL_REQUEST_BADGE.conflicts).toMatchObject({ label: 'Has conflicts', tone: 'bad' })
    expect(PULL_REQUEST_BADGE['review-waiting']).toMatchObject({ label: 'Waiting on review', tone: 'muted' })
    expect(PULL_REQUEST_BADGE['changes-requested']).toMatchObject({ label: 'Changes requested', tone: 'warn' })
    expect(PULL_REQUEST_BADGE.approved).toMatchObject({ label: 'Approved', tone: 'ok' })
    expect(PULL_REQUEST_BADGE.ready).toMatchObject({ label: 'Ready to merge', tone: 'ok' })
    // The shape a row starts with is drawn in its lifecycle badge's colour.
    expect(PULL_REQUEST_GLYPH_TONE).toEqual({ open: 'ok', draft: 'muted', merged: 'accent', closed: 'bad' })
  })

  it('has every badge in the priority list and an Indonesian word for every label', () => {
    const all = Object.entries(PULL_REQUEST_BADGE)
      .filter(([, look]) => look.dimension !== 'lifecycle')
      .map(([key]) => key)
    expect([...PULL_REQUEST_BADGE_PRIORITY].sort()).toEqual(all.sort())
    const labels = [
      ...Object.values(PULL_REQUEST_BADGE).map((look) => look.label),
      ...Object.values(PULL_REQUEST_REVIEW_STAGE_LABEL),
      '1 new reply',
      '+{0}',
      'by {0}',
      'Assigned to {0}',
      'Also: {0}',
    ]
    for (const label of labels) expect(indonesian[label], label).toBeTruthy()
    expect(translate('id', 'Checks failed')).toBe('Check gagal')
    expect(translate('id', 'Draft')).toBe('Draf')
  })

  it('lays each side out in a fixed order: lifecycle, Ramu, review, checks, merging', () => {
    expect(PULL_REQUEST_DIMENSION_ORDER).toEqual(['lifecycle', 'ramu', 'review', 'checks', 'merge'])
    const badges = pullRequestBadges(
      pr({ checks: 'failure', mergeable: 'conflicts', reviewDecision: 'changes-requested' }),
      { agentWorking: true },
    )
    expect(badges.map((badge) => badge.dimension)).toEqual(['lifecycle', 'ramu', 'review', 'checks', 'merge'])
  })
})

describe('combinations of states', () => {
  it('open with failed checks, conflicts and changes requested shows each, the conflict most urgent', () => {
    const state = pullRequestStateOf(
      pr({ checks: 'failure', mergeable: 'conflicts', reviewDecision: 'changes-requested' }),
    )
    expect(keys(state.badges)).toEqual(['open', 'changes-requested', 'checks-failed', 'conflicts'])
    expect(state.lifecycle.key).toBe('open')
    expect(state.urgent?.key).toBe('conflicts')
    expect(keys(state.more)).toEqual(['changes-requested', 'checks-failed'])
    expect(state.stage).toBe('conflicts')
  })

  it('a draft with checks running', () => {
    const state = pullRequestStateOf(pr({ draft: true, checks: 'pending' }))
    expect(keys(state.badges)).toEqual(['draft', 'checks-running'])
    // A draft is not ready for anyone yet, so its checks read quietly; the moving mark still says they run.
    expect(state.urgent).toMatchObject({ key: 'checks-running', running: true, tone: 'muted' })
    expect(state.more).toEqual([])
  })

  it('merged or closed shows only its lifecycle, whatever its review, checks and merging said', () => {
    for (const end of ['merged', 'closed'] as const) {
      const state = pullRequestStateOf(
        pr({ state: end, checks: 'failure', mergeable: 'conflicts', reviewDecision: 'changes-requested' }),
        { draftsReady: true },
      )
      expect(keys(state.badges)).toEqual([end])
      expect(state.urgent).toBeNull()
    }
  })

  it('approved, passing and clean reads ready to merge', () => {
    const state = pullRequestStateOf(pr({ reviewDecision: 'approved', checks: 'success', mergeable: 'clean' }))
    expect(keys(state.badges)).toEqual(['open', 'approved', 'checks-passed', 'ready'])
    expect(state.urgent?.key).toBe('ready')
    expect(state.stage).toBe('ready')
  })

  it('is not ready while review or checks still hold it, and blocked only once neither does', () => {
    expect(
      keys(pullRequestBadges(pr({ reviewDecision: 'review-required', checks: 'success', mergeable: 'clean' }))),
    ).toEqual(['open', 'review-waiting', 'checks-passed'])
    expect(keys(pullRequestBadges(pr({ reviewDecision: 'review-required', mergeable: 'blocked' })))).toEqual([
      'open',
      'review-waiting',
    ])
    expect(
      keys(pullRequestBadges(pr({ reviewDecision: 'approved', checks: 'success', mergeable: 'blocked' }))),
    ).toEqual(['open', 'approved', 'checks-passed', 'blocked'])
    // A draft is never ready to merge.
    expect(keys(pullRequestBadges(pr({ draft: true, mergeable: 'clean' })))).toEqual(['draft'])
  })

  it('says behind, auto-merge and the merge queue on the merging side', () => {
    expect(pullRequestStateOf(pr({ mergeable: 'behind', reviewDecision: 'approved' })).urgent?.key).toBe('behind')
    expect(keys(pullRequestBadges(pr({ merging: 'auto', checks: 'pending' })))).toEqual([
      'open',
      'checks-running',
      'auto-merge',
    ])
    expect(keys(pullRequestBadges(pr({ merging: 'queued', reviewDecision: 'approved' })))).toEqual([
      'open',
      'approved',
      'queued',
    ])
    // Conflicts outrank auto-merge, which cannot go ahead until they are resolved.
    expect(pullRequestBadges(pr({ merging: 'auto', mergeable: 'conflicts' })).at(-1)?.key).toBe('conflicts')
  })

  it('puts Ramu’s own work first: drafted replies before anything the service says', () => {
    const state = pullRequestStateOf(pr({ checks: 'failure', mergeable: 'conflicts' }), { draftsReady: true })
    expect(state.urgent?.key).toBe('replies-ready')
    expect(pullRequestStateOf(pr({ checks: 'pending' }), { agentWorking: true }).urgent).toMatchObject({
      key: 'agent-working',
      running: true,
    })
  })

  it('an open pull request with nothing to say shows its lifecycle alone', () => {
    const state = pullRequestStateOf(pr())
    expect(keys(state.badges)).toEqual(['open'])
    expect(state.urgent).toBeNull()
  })

  it('picks the most urgent by the priority list whatever order the badges come in', () => {
    const summary = pullRequestBadgeSummary(
      pullRequestBadges(pr({ reviewDecision: 'review-required', checks: 'pending', mergeable: 'behind' })),
    )
    expect(summary.urgent?.key).toBe('checks-running')
    expect(keys(summary.more)).toEqual(['review-waiting', 'behind'])
  })
})

describe('the person’s side of it', () => {
  it('words a review asked of them, and one they gave, on the review side', () => {
    expect(pullRequestStateOf(pr({ group: 'review', reviewDecision: 'review-required' })).urgent).toMatchObject({
      key: 'review-requested',
      tone: 'warn',
    })
    const reviewed = pr({ group: 'review', viewerReview: { verdict: 'comment', current: true } })
    expect(pullRequestStateOf(reviewed).badges[1]?.label).toBe('You reviewed')
  })

  it('says what happened since their review, in place of the review badge', () => {
    const view = (followUp: NonNullable<Parameters<typeof pullRequestBadges>[2]>['followUp']) =>
      pullRequestBadges(pr({ reviewDecision: 'review-required' }), {}, { followUp })[1]
    expect(view({ kind: 'waiting' })).toMatchObject({ label: 'Waiting on author', tone: 'muted' })
    expect(view({ kind: 're-requested', at: 1 })).toMatchObject({ label: 'Re-review requested', tone: 'warn' })
    expect(view({ kind: 'commits', at: 1 })).toMatchObject({ label: 'New commits since your review' })
    expect(view({ kind: 'replies', count: 1, at: 1 })).toMatchObject({ label: '1 new reply' })
    expect(view({ kind: 'replies', count: 3, at: 1 })).toMatchObject({ label: '{0} new replies', values: { 0: 3 } })
    expect(view({ kind: 'unknown' })?.key).toBe('review-waiting')
  })

  it('reads someone else’s pull request quietly, keeping lifecycle colours and the accent', () => {
    const others = pullRequestStateOf(pr({ group: 'other', checks: 'failure', merging: 'auto' }))
    expect(others.badges.map((badge) => [badge.key, badge.tone])).toEqual([
      ['open', 'ok'],
      ['checks-failed', 'muted'],
      ['auto-merge', 'accent'],
    ])
  })
})

describe('a pull request known only by its stage', () => {
  it('shows the badge its list row shows beside its lifecycle, for every stage', () => {
    for (const stage of STAGES) {
      const badge = pullRequestStageBadge(stage)
      expect(badge.label, stage).toBe(PULL_REQUEST_STAGE_LABEL[stage])
      expect(PULL_REQUEST_BADGE[badge.key as keyof typeof PULL_REQUEST_BADGE]).toBeTruthy()
    }
    expect(pullRequestStageBadge('review-required', { asked: true }).label).toBe('Review requested')
  })

  it('reads a stage a newer host names, which this app does not know, as an open pull request', () => {
    expect(pullRequestStageBadge('in-review-queue' as PullRequestStage).key).toBe('open')
  })

  it('reads the same on a thread as on the list row of the same pull request', () => {
    const fields = pr({ checks: 'failure', reviewDecision: 'review-required' })
    const list = pullRequestStateOf(fields)
    expect(taskPullRequestState({ stage: list.stage, role: 'author' })).toEqual(list.urgent)
  })

  it('reads the person’s review stage on a thread reviewing someone else’s pull request', () => {
    const tones: Record<PullRequestReviewStage, string> = {
      reviewing: 'accent',
      'review-sent': 'muted',
      approved: 'ok',
      'changes-requested': 'warn',
      'updated-since-review': 'warn',
    }
    for (const [reviewStage, tone] of Object.entries(tones) as [PullRequestReviewStage, string][]) {
      expect(taskPullRequestState({ stage: 'review-required', role: 'reviewer', reviewStage })).toMatchObject({
        key: `review:${reviewStage}`,
        label: PULL_REQUEST_REVIEW_STAGE_LABEL[reviewStage],
        tone,
      })
    }
    // Once it is merged its lifecycle says it, not the review.
    expect(taskPullRequestState({ stage: 'merged', role: 'reviewer', reviewStage: 'approved' }).key).toBe('merged')
  })

  it('sorts closest to merging first, one rank per stage', () => {
    expect(new Set(Object.values(PULL_REQUEST_STAGE_RANK)).size).toBe(STAGES.length)
    expect(pullRequestStateOf(pr({ reviewDecision: 'approved', mergeable: 'clean' })).rank).toBeLessThan(
      pullRequestStateOf(pr({ draft: true })).rank,
    )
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
