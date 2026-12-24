import { describe, expect, it } from 'vitest'
import type { PullRequestComment, PullRequestSummary, PullRequestThread } from '../src/types'
import {
  reviewAnswers,
  reviewTurn,
  threadNeedsAuthor,
  threadsToAddress,
  withThreadAnswers,
} from '../src/pullRequestAnswers'
import { reviewersToAskAgain, pullRequestReadiness } from '../src/pullRequestReadiness'
import { pullRequestNextStep, pullRequestStatusOf, taskPullRequestState } from '../src/pullRequestState'
import { pullRequestNeedsReviewer, pullRequestRowDetail, pullRequestStage } from '../src/pullRequests'
import { translate } from '../src/i18n'

const comment = (author: string, createdAt: number, extra: Partial<PullRequestComment> = {}): PullRequestComment => ({
  id: `${author}-${createdAt}`,
  author,
  bot: false,
  trusted: true,
  body: 'Text',
  createdAt,
  ...extra,
})
const thread = (comments: PullRequestComment[], extra: Partial<PullRequestThread> = {}): PullRequestThread => ({
  id: comments.map((entry) => entry.id).join(),
  path: 'src/a.ts',
  line: 1,
  outdated: false,
  resolved: false,
  resolvable: true,
  comments,
  ...extra,
})
const pr = (extra: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 165,
  title: 'Add export',
  url: 'https://example.com/pull/165',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'export',
  author: 'Me',
  fork: false,
  reviewDecision: 'changes-requested',
  changesRequestedBy: ['ana'],
  checks: 'success',
  mergeable: 'unknown',
  openThreads: 0,
  requestedReviewers: ['ana'],
  group: 'mine',
  updatedAt: 1,
  ...extra,
})
const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
/** What a row, the next step and the readiness list say of a pull request with these threads. */
const seen = (threads: PullRequestThread[], extra: Partial<PullRequestSummary> = {}) => {
  const row = withThreadAnswers(pr(extra), threads)
  const stage = pullRequestStage(row)
  const { key, badge } = pullRequestStatusOf({ pr: row, stage })
  return {
    row,
    stage,
    says: t(badge.label, badge.values),
    status: key,
    next: pullRequestNextStep({ pr: row, stage }),
    turn: reviewTurn(row),
    open: pullRequestReadiness(row, row.openThreads!, t).open.map((entry) => entry.text),
  }
}

const asked = thread([comment('ana', 10)])
const answered = thread([comment('ana', 10), comment('me', 20)])

describe('whether a conversation needs the author', () => {
  it('waits on the author until the author has the last word, whatever that word is', () => {
    expect(threadNeedsAuthor(asked, 'Me')).toBe(true)
    expect(threadNeedsAuthor(answered, 'Me')).toBe(false)
    expect(threadNeedsAuthor(thread([comment('ana', 10), comment('me', 20, { body: 'I’ll look' })]), 'me')).toBe(false)
    expect(threadNeedsAuthor(thread([...answered.comments, comment('ana', 30)]), 'me')).toBe(true)
    // A colleague's answer is not the author's.
    expect(threadNeedsAuthor(thread([comment('ana', 10), comment('bo', 20)]), 'me')).toBe(true)
  })

  it('leaves resolved conversations out and keeps outdated ones in', () => {
    expect(threadNeedsAuthor({ ...asked, resolved: true }, 'me')).toBe(false)
    expect(threadNeedsAuthor({ ...asked, outdated: true }, 'me')).toBe(true)
  })

  it('takes a bot’s comment on a line as a question, and its report on the whole pull request as none', () => {
    const bot = comment('coverage', 10, { bot: true })
    expect(threadNeedsAuthor(thread([bot]), 'me')).toBe(true)
    expect(threadNeedsAuthor(thread([bot], { path: null, line: null }), 'me')).toBe(false)
  })

  it('takes a comment with no thread of its own as answered by whatever the author wrote after it', () => {
    const general = thread([comment('ana', 10)], { path: null, line: null, resolvable: false })
    expect(threadNeedsAuthor(general, 'me')).toBe(true)
    expect(threadNeedsAuthor({ ...general, answeredAt: 5 }, 'me')).toBe(true)
    expect(threadNeedsAuthor({ ...general, answeredAt: 20 }, 'me')).toBe(false)
  })

  it('hands over only what is left, and everything open for another round', () => {
    expect(threadsToAddress([asked, answered], 'me')).toEqual([asked])
    expect(threadsToAddress([answered, { ...asked, resolved: true }], 'me')).toEqual([answered])
  })

  it('names people as waited on, never a bot', () => {
    const toBot = thread([comment('lint', 10, { bot: true }), comment('me', 20)])
    expect(reviewAnswers([answered, toBot], 'me')).toEqual({ waiting: 0, on: ['ana'], repliedAt: 20 })
  })
})

describe('a pull request after its author answered', () => {
  it('waits on the reviewer everywhere, and still says the request stands', () => {
    const after = seen([answered, answered], { changesRequestedAt: 10, mergeable: 'blocked' })
    expect(after).toMatchObject({
      stage: 'review-required',
      says: 'Replied · waiting on ana',
      status: 'waiting',
      next: 'wait-review',
      turn: { needsAuthor: false, left: 0, canAddress: false, waitingOn: ['ana'] },
    })
    expect(after.open).toContain('Replied · waiting on ana · requested changes still hold the merge')
    expect(after.open).toContain('2 open conversations, all answered')
    const link = { number: 165, stage: after.stage, replied: ['ana'] }
    expect(pullRequestRowDetail(link, t)).toContain('Replied · waiting on ana')
    expect(taskPullRequestState(link).tone).toBe('muted')
    expect(pullRequestNeedsReviewer(link)).toBe(false)
  })

  it('keeps asking while something is left, counting only that', () => {
    const partly = seen([asked, answered, answered])
    expect(partly).toMatchObject({
      stage: 'changes-requested',
      says: 'Changes requested',
      next: 'address-comments',
      turn: { left: 1, canAddress: true, waitingOn: null },
    })
    expect(partly.open).toContain('1 of 3 open conversations left to answer')
  })

  it('comes back when the reviewer comments or asks for changes again', () => {
    expect(seen([thread([...answered.comments, comment('ana', 30)])]).turn.needsAuthor).toBe(true)
    expect(seen([answered], { changesRequestedAt: 30 })).toMatchObject({
      stage: 'changes-requested',
      turn: { needsAuthor: true, waitingOn: null },
    })
  })

  it('has nothing to hand over when changes were asked for without a word', () => {
    expect(seen([], { changesRequestedAt: 10 })).toMatchObject({
      stage: 'changes-requested',
      next: 'none',
      turn: { needsAuthor: true, canAddress: false },
    })
  })

  it('counts every open conversation where nothing has read them, and keeps the button for a review’s own text', () => {
    expect(reviewTurn(pr({ openThreads: 3 }))).toMatchObject({ needsAuthor: true, left: 3, canAddress: true })
    expect(reviewTurn(pr({ openThreads: 0 }))).toMatchObject({ needsAuthor: true, left: 0, canAddress: true })
    expect(reviewTurn(pr({ reviewDecision: null }))).toMatchObject({ needsAuthor: false, waitingOn: null })
  })

  it('is ready once approved, unless the service wants the conversations resolved', () => {
    const approved: Partial<PullRequestSummary> = {
      reviewDecision: 'approved',
      changesRequestedBy: [],
      mergeable: 'clean',
    }
    expect(seen([answered], approved)).toMatchObject({ stage: 'ready', next: 'merge' })
    expect(seen([asked], approved)).toMatchObject({ stage: 'review-required', next: 'address-comments' })
    expect(seen([answered], { ...approved, mergeable: 'blocked' })).toMatchObject({
      stage: 'review-required',
      says: 'Replied · waiting on ana',
    })
  })

  it('leaves someone else’s pull request with its reviewers', () => {
    expect(seen([answered], { group: 'other' }).says).toBe('Waiting on review')
    expect(seen([asked], { group: 'other' }).says).toBe('Waiting on author')
  })

  it('offers asking again only where the service can, and only those not asked already', () => {
    const row = withThreadAnswers(pr({ requestedReviewers: [] }), [answered])
    expect(reviewersToAskAgain('github', row)).toEqual(['ana'])
    expect(reviewersToAskAgain('azure', row)).toEqual(['ana'])
    expect(reviewersToAskAgain('gitlab', row)).toEqual([])
    expect(reviewersToAskAgain('bitbucket', row)).toEqual([])
    expect(reviewersToAskAgain('github', { ...row, requestedReviewers: ['Ana'] })).toEqual([])
    expect(reviewersToAskAgain('github', withThreadAnswers(row, [asked]))).toEqual([])
  })
})
