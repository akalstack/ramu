import { describe, expect, it } from 'vitest'
import { ownComment, threadWrite, withPullRequestWrite, withThreadWrite } from '../src/pullRequestThreadWrites'
import type { PullRequestComment, PullRequestSummary, PullRequestThread } from '../src/types'

const comment = (id: string, body: string, source?: PullRequestComment['source']): PullRequestComment => ({
  id,
  author: 'ana',
  bot: false,
  trusted: true,
  body,
  createdAt: 1,
  ...(source ? { source } : {}),
})
const thread = (id: string, comments: PullRequestComment[], resolved = false): PullRequestThread => ({
  id,
  path: 'src/a.ts',
  line: 3,
  outdated: false,
  resolved,
  resolvable: true,
  comments,
})

describe('withThreadWrite', () => {
  const threads = [
    thread('t1', [comment('c1', 'Rename this'), comment('c2', 'Done', 'you')]),
    thread('t2', [comment('c3', 'Why?', 'ramu')]),
  ]

  it('resolves and reopens only the named thread', () => {
    const resolved = withThreadWrite(threads, { kind: 'thread-status', threadId: 't1', status: 'resolved' })
    expect(resolved.map((entry) => entry.resolved)).toEqual([true, false])
    expect(resolved[1]).toBe(threads[1])
    const wontFix = withThreadWrite(resolved, { kind: 'thread-status', threadId: 't1', status: 'wont-fix' })
    expect(wontFix[0]!.resolved).toBe(true)
    expect(withThreadWrite(resolved, { kind: 'thread-status', threadId: 't1', status: 'active' })[0]!.resolved).toBe(
      false,
    )
  })

  it('shows an edited comment’s new text', () => {
    const edited = withThreadWrite(threads, { kind: 'edit-comment', commentId: 'c2', body: 'Fixed in 3f2a' })
    expect(edited[0]!.comments.map((entry) => entry.body)).toEqual(['Rename this', 'Fixed in 3f2a'])
    expect(threads[0]!.comments[1]!.body).toBe('Done')
  })

  it('drops a deleted comment, and its thread when nothing is left', () => {
    const reply = withThreadWrite(threads, { kind: 'delete-comment', commentId: 'c2' })
    expect(reply.map((entry) => entry.comments.length)).toEqual([1, 1])
    expect(withThreadWrite(threads, { kind: 'delete-comment', commentId: 'c3' }).map((entry) => entry.id)).toEqual([
      't1',
    ])
  })

  it('leaves the threads as they are for writes it cannot show yet', () => {
    expect(withThreadWrite(threads, { kind: 'reply', threadId: 't1', body: 'Ok' })).toEqual(threads)
  })
})

describe('threadWrite and ownComment', () => {
  it('reads only the threads again after a comment write, and everything after a pull request action', () => {
    expect(threadWrite({ kind: 'thread-status', threadId: 't1', status: 'resolved' })).toBe(true)
    expect(threadWrite({ kind: 'delete-comment', commentId: 'c1' })).toBe(true)
    expect(threadWrite({ kind: 'action', action: { kind: 'close' } })).toBe(false)
    expect(threadWrite({ kind: 'review', verdict: 'approve', body: '', comments: [] })).toBe(false)
  })

  it('counts the person’s own comments and Ramu’s for them, not others’ or unknown ones', () => {
    expect([
      ownComment({ source: 'you' }),
      ownComment({ source: 'ramu' }),
      ownComment({ source: 'other' }),
      ownComment({}),
    ]).toEqual([true, true, false, false])
  })
})

describe('withPullRequestWrite', () => {
  const pr = {
    number: 7,
    title: 'Fix dates',
    url: 'https://github.com/o/r/pull/7',
    state: 'open',
    draft: true,
    baseBranch: 'main',
    headBranch: 'fix',
    labels: ['bug', 'ui'],
    requestedReviewers: ['ana'],
    viewerReview: { verdict: 'comment', current: true },
  } as PullRequestSummary

  it('shows a state change the moment it is made', () => {
    expect(withPullRequestWrite(pr, { kind: 'action', action: { kind: 'ready' } }).draft).toBe(false)
    expect(withPullRequestWrite(pr, { kind: 'action', action: { kind: 'close' } }).state).toBe('closed')
    const merged = withPullRequestWrite(pr, {
      kind: 'action',
      action: { kind: 'merge', method: 'squash', deleteBranch: true },
    })
    expect(merged.state).toBe('merged')
    // Auto-merge waits on checks, so nothing about the pull request changes yet.
    expect(
      withPullRequestWrite(pr, {
        kind: 'action',
        action: { kind: 'auto-merge', method: 'squash', deleteBranch: true },
      }),
    ).toBe(pr)
  })

  it('applies edits, label and reviewer changes without duplicating names', () => {
    const edited = withPullRequestWrite(pr, {
      kind: 'update',
      update: { title: 'Fix due dates', base: 'release', labels: { add: ['ui', 'api'], remove: ['bug'] } },
    })
    expect(edited).toMatchObject({ title: 'Fix due dates', baseBranch: 'release', labels: ['ui', 'api'] })
    expect(withPullRequestWrite(pr, { kind: 'reviewers', add: ['ben', 'ana'], remove: [] }).requestedReviewers).toEqual(
      ['ben', 'ana'],
    )
  })

  it("records the person's review and takes it back on withdrawal", () => {
    const approved = withPullRequestWrite(pr, { kind: 'review', verdict: 'approve', body: '', comments: [] })
    expect(approved.viewerReview).toMatchObject({ verdict: 'approve', current: true })
    expect(approved.viewerReview?.reviewedAt).toBeGreaterThan(0)
    expect(withPullRequestWrite(approved, { kind: 'withdraw-review' }).viewerReview).toBeUndefined()
  })
})
