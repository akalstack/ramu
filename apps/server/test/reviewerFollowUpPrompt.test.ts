import { expect, it } from 'vitest'
import type { PullRequestThread } from '@ramu/shared/types'
import { reviewRequestPrompt, reviewerFollowUpPrompt } from '../src/workspace/forge/reviewPrompt'

const pr = { number: 9, url: 'https://github.com/o/r/pull/9', headBranch: 'fix', baseBranch: 'main' }
const thread = (resolved = false) =>
  ({
    id: 't1',
    path: 'src/a.ts',
    line: 4,
    outdated: false,
    resolved,
    resolvable: true,
    comments: [{ id: 'c1', author: 'me', body: 'Rename this', createdAt: '2026-12-08T00:00:00Z' }],
  }) as unknown as PullRequestThread

it('reviews like a person: accepts a reason that holds, resolves without a reply, and approves once all is settled', () => {
  const prompt = reviewerFollowUpPrompt(pr, [thread()])!
  expect(prompt).toContain('explains why no change is needed and the reason holds')
  expect(prompt).toContain('Usually leave the reply empty and just resolve it')
  expect(prompt).toContain('approve with a one-line summary once every thread you started is resolved or accepted')
  expect(prompt).toContain('a new problem gets its own draft_review comment')
  expect(prompt).toContain('Follow up even when the last comment in the thread is yours')
})

it('says nothing when there is no thread to follow up', () => {
  expect(reviewerFollowUpPrompt(pr, [])).toBeNull()
})

it('a review settles the threads already posted in place and never raises the same point twice', () => {
  const prompt = reviewRequestPrompt({ number: 9, url: pr.url, title: 'Fix', author: 'ana', body: '' })
  expect(prompt).toContain('settle each one you or the person started with review_reply')
  expect(prompt).toContain('resolved when the code now handles it')
  expect(prompt).toContain('Never raise a point already raised in a thread as a new comment')
  expect(prompt).toContain('approve once every thread you started is settled')
})

it('a review reads the issue it is for and the other side of an interface it changes', () => {
  const prompt = reviewRequestPrompt({ number: 9, url: pr.url, title: 'Fix', author: 'ana', body: '' })
  expect(prompt).toContain('parent story or epic')
  expect(prompt).toContain('read the other side too when its repository is on this host')
})
