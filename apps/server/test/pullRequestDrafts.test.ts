import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionInfo, PullRequestThread } from '@ramu/shared/types'
import { reviewAnswers } from '@ramu/shared/pullRequestAnswers'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { PullRequestDrafts } from '../src/background/pullRequestDrafts'
import { currentBranch, mergeUpstream, push } from '../src/workspace/git'
import {
  pullRequestStatus,
  replyBatch,
  replyToThread,
  requestReviews,
  resolveThread,
  reviewThreads,
  serviceOf,
  setThreadStatus,
  submitReview,
} from '../src/workspace/forge'
import type { PullRequestPlace } from '../src/background/pullRequestWrites'

vi.mock('../src/workspace/git', () => ({ currentBranch: vi.fn(), push: vi.fn(), mergeUpstream: vi.fn() }))
vi.mock('../src/workspace/forge', () => ({
  pullRequestStatus: vi.fn(),
  replyToThread: vi.fn(),
  requestReviews: vi.fn(),
  resolveThread: vi.fn(),
  reviewThreads: vi.fn(),
  submitReview: vi.fn(),
  replyBatch: vi.fn(),
  serviceOf: vi.fn(),
  setThreadStatus: vi.fn(),
  deleteComment: vi.fn(),
}))

const URL = 'https://github.com/o/r/pull/7'
let db: Db, ws: Workspace, drafts: PullRequestDrafts, reviewDrafted: ReturnType<typeof vi.fn>
let threads: PullRequestThread[]
let place: PullRequestPlace
const order: string[] = []

const thread = (id: string, author = 'ana'): PullRequestThread => ({
  id,
  path: 'src/a.ts',
  line: 1,
  outdated: false,
  resolved: false,
  resolvable: true,
  comments: [{ id: `${id}-c`, author, bot: false, trusted: true, body: 'Please rename', createdAt: 1 }],
})

beforeEach(() => {
  vi.resetAllMocks()
  order.length = 0
  db = openDb(':memory:')
  ws = new Workspace(db, '/tmp/ramu-pr-drafts-test')
  vi.spyOn(ws, 'checkoutOf').mockReturnValue({ cwd: '/repo' } as ReturnType<Workspace['checkoutOf']>)
  const session = { id: 'session', taskId: 'task', state: 'idle', covers: ['/repo'] } as AgentSessionInfo
  reviewDrafted = vi.fn()
  const agents = { get: () => session, list: () => [session], reviewDrafted } as unknown as AgentService
  drafts = new PullRequestDrafts(
    ws,
    agents,
    () => {},
    () => 'me',
  )
  threads = [thread('t1'), thread('t2', 'bo')]
  place = {
    taskId: 'task',
    cwd: '/repo',
    repoId: 'repo',
    repoName: 'web',
    url: URL,
    number: 7,
    title: 'Fix',
    service: 'github',
    author: 'me',
    account: 'me',
    role: 'author',
  }
  drafts.locate = async () => place
  vi.mocked(serviceOf).mockResolvedValue('github')
  vi.mocked(currentBranch).mockResolvedValue('fix')
  vi.mocked(pullRequestStatus).mockResolvedValue({
    availability: 'ready',
    pullRequest: { state: 'open', url: URL } as never,
  })
  vi.mocked(reviewThreads).mockImplementation(async () => structuredClone(threads))
  vi.mocked(push).mockImplementation(async () => {
    order.push('push')
  })
  vi.mocked(replyToThread).mockImplementation(async (_cwd, _url, threadId) => {
    order.push(`reply:${threadId}`)
    return `posted-${threadId}`
  })
  vi.mocked(resolveThread).mockResolvedValue()
  vi.mocked(setThreadStatus).mockResolvedValue()
  vi.mocked(requestReviews).mockImplementation(async (_cwd, _url, reviewers) => {
    order.push(`review:${reviewers.join(',')}`)
  })
})
afterEach(() => db.close())

function round() {
  const batch = drafts.begin({
    url: URL,
    number: 7,
    repoId: 'repo',
    branch: 'fix',
    sessionId: 'session',
    role: 'author',
    threads,
    reviewers: drafts.reviewersOf('repo', threads),
  })
  return {
    ...batch,
    drafts: [
      { threadId: 't1', outcome: 'fixed' as const, reply: 'Renamed it.', commit: 'abc1234' },
      { threadId: 't2', outcome: 'skipped' as const, reply: '', commit: null },
    ],
  }
}

describe('drafted review replies', () => {
  it('pushes before posting, links the fix commit, skips skipped threads and asks reviewers again', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    const result = await drafts.sendReplies(batch.id, {
      push: true,
      resolveFixed: true,
      requestReview: true,
      edits: [],
    })
    expect(order).toEqual(['push', 'reply:t1', 'review:ana,bo'])
    expect(vi.mocked(replyToThread).mock.calls[0]![3]).toBe('Renamed it.\n\nFixed in abc1234.')
    expect(resolveThread).toHaveBeenCalledWith('/repo', URL, 't1')
    expect(result).toMatchObject({ pushed: true, posted: 1, failed: [] })
    expect(drafts.get(URL)).toBeNull()
  })

  it('hands on the threads with the replies in place, so rows say replied before the service is read again', async () => {
    vi.mocked(pullRequestStatus).mockResolvedValue({
      availability: 'ready',
      pullRequest: { state: 'open', url: URL, author: 'me' } as never,
    })
    drafts.answered = vi.fn()
    // One that posts replies one by one, so one can fail alone.
    vi.mocked(serviceOf).mockResolvedValue('bitbucket')
    const batch = round()
    batch.drafts[1] = { threadId: 't2', outcome: 'question', reply: 'Which one?', commit: null } as never
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(replyToThread).mockImplementation(async (_cwd, _url, threadId) => {
      if (threadId === 't2') throw new Error('No network')
      return 'posted'
    })
    const input = { push: false, resolveFixed: false, requestReview: false, edits: [] }
    await drafts.sendReplies(batch.id, input)
    const [repoId, url, after, author] = vi.mocked(drafts.answered).mock.calls[0]!
    expect([repoId, url, author]).toEqual(['repo', URL, 'me'])
    // One reply failed, so that thread still needs its author.
    expect(reviewAnswers(after, author)).toMatchObject({ waiting: 1, on: ['ana'] })
  })

  it('posts nothing when the push fails', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(push).mockRejectedValue(new Error('rejected'))
    await expect(
      drafts.sendReplies(batch.id, { push: true, resolveFixed: false, requestReview: true, edits: [] }),
    ).rejects.toThrow('rejected')
    expect(replyToThread).not.toHaveBeenCalled()
    expect(drafts.get(URL)?.id).toBe(batch.id)
  })

  const REJECTED = new Error(
    'git push failed: ! [rejected] fix -> fix (non-fast-forward)\nhint: Updates were rejected because the tip of your current branch is behind',
  )
  const send = (batchId: string, extra: { push?: boolean; updateFirst?: boolean } = {}) =>
    drafts.sendReplies(batchId, {
      push: true,
      resolveFixed: false,
      requestReview: false,
      edits: [],
      ...extra,
    })

  it('reports a rejected push as an explanation, posts nothing and keeps the round', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(push).mockRejectedValue(REJECTED)
    const result = await send(batch.id)
    expect(result.pushRejected?.reason).toBe('behind')
    expect(result.pushRejected?.details).toContain('non-fast-forward')
    expect(result.failed[0]!.error).not.toContain('git push')
    expect(result).toMatchObject({ pushed: false, posted: 0 })
    expect(replyToThread).not.toHaveBeenCalled()
    expect(mergeUpstream).not.toHaveBeenCalled()
    expect(drafts.get(URL)?.id).toBe(batch.id)
  })

  it('updates the branch and pushes again, then posts once', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(push).mockRejectedValueOnce(REJECTED).mockResolvedValue(undefined)
    vi.mocked(mergeUpstream).mockResolvedValue({ conflicts: false })
    const result = await send(batch.id, { updateFirst: true })
    expect(push).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ pushed: true, posted: 1, failed: [] })
    expect(result.pushRejected).toBeUndefined()
    expect(vi.mocked(replyToThread)).toHaveBeenCalledTimes(1)
  })

  it('stops on a conflicting update without a second push or any reply', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(push).mockRejectedValue(REJECTED)
    vi.mocked(mergeUpstream).mockResolvedValue({ conflicts: true })
    const result = await send(batch.id, { updateFirst: true })
    expect(result.pushRejected?.reason).toBe('conflicts')
    expect(push).toHaveBeenCalledTimes(1)
    expect(replyToThread).not.toHaveBeenCalled()
  })

  it('replies without pushing after a rejection, and a further retry does not post again', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(push).mockRejectedValue(REJECTED)
    expect((await send(batch.id)).pushRejected).toBeTruthy()
    const result = await send(batch.id, { push: false })
    expect(result).toMatchObject({ pushed: false, posted: 1, failed: [] })
    expect(replyToThread).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('still throws other push failures', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(push).mockRejectedValue(new Error('Permission denied'))
    await expect(send(batch.id, { updateFirst: true })).rejects.toThrow('Permission denied')
  })

  it('never posts a reply twice: a retry skips what reached the thread before a lost answer', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    threads[0]!.comments.push({
      id: 'already',
      author: 'me',
      bot: false,
      trusted: true,
      body: 'Renamed it.\n\nFixed in abc1234.',
      createdAt: Date.now() + 1,
    })
    const result = await drafts.sendReplies(batch.id, {
      push: false,
      resolveFixed: false,
      requestReview: false,
      edits: [],
    })
    expect(replyToThread).not.toHaveBeenCalled()
    expect(result.posted).toBe(1)
  })

  it('keeps a failed reply with its error for a retry, and sends the person’s edits', async () => {
    // A service without pending reviews sends each reply on its own, so one can fail while the other lands.
    vi.mocked(serviceOf).mockResolvedValue('gitlab')
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(replyToThread).mockRejectedValueOnce(new Error('HTTP 502'))
    const result = await drafts.sendReplies(batch.id, {
      push: false,
      resolveFixed: false,
      requestReview: true,
      edits: [{ threadId: 't2', outcome: 'question', reply: 'Which name do you prefer?' }],
    })
    expect(result.failed).toEqual([{ threadId: 't1', error: 'HTTP 502' }])
    expect(order).toEqual(['reply:t2'])
    const kept = drafts.get(URL)
    expect(kept?.kind === 'replies' && kept.drafts.find((draft) => draft.threadId === 't1')?.error).toBe('HTTP 502')
    expect(kept?.kind === 'replies' && kept.drafts.find((draft) => draft.threadId === 't2')?.postedId).toBe('posted-t2')
  })

  it('refuses to send from another branch', async () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    vi.mocked(currentBranch).mockResolvedValue('main')
    await expect(
      drafts.sendReplies(batch.id, { push: true, resolveFixed: false, requestReview: false, edits: [] }),
    ).rejects.toThrow('Switch back to fix')
    expect(push).not.toHaveBeenCalled()
  })

  it('asks for review again only from trusted people other than the person', () => {
    threads.push({
      ...thread('t3', 'me'),
    })
    expect(drafts.reviewersOf('repo', threads)).toEqual(['ana', 'bo'])
  })

  it('keeps the person’s edits on the host and lets a later round keep unsent drafts', () => {
    const batch = round()
    ws.setAppState('pull-request-drafts', [batch])
    drafts.edit(batch.id, { kind: 'replies', edits: [{ threadId: 't2', outcome: 'question', reply: ' Which name? ' }] })
    const edited = drafts.get(URL)
    expect(edited?.kind === 'replies' && edited.drafts.find((draft) => draft.threadId === 't2')).toMatchObject({
      outcome: 'question',
      reply: 'Which name?',
    })
    const next = drafts.begin({
      url: URL,
      number: 7,
      repoId: 'repo',
      branch: 'fix',
      sessionId: 'session',
      role: 'author',
      threads: [threads[1]!],
      reviewers: [],
    })
    if (next.kind !== 'replies') throw new Error('The author’s round became a review')
    expect(next.id).toBe(batch.id)
    expect(next.drafts.map((draft) => draft.threadId)).toEqual(['t2'])
    expect(next.threads.map((thread) => thread.id)).toEqual(['t2'])
  })
})

describe('a drafted review', () => {
  type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>
  const tools: Record<string, Handler> = {}
  beforeEach(() => {
    place = { ...place, author: 'ana', role: 'reviewer' }
    drafts.register(
      { registerTool: (name: string, _def: unknown, handler: Handler) => (tools[name] = handler) } as never,
      'session',
    )
  })

  it("takes a summary as the body and the thread's own pull request when the url is left out", async () => {
    drafts.beginReview({ url: URL, number: 7, repoId: 'repo', sessionId: 'session' })
    const result = await tools.draft_review!({ verdict: 'comment', summary: 'Looks right.', comments: [] })
    expect(result.isError).toBeFalsy()
    expect(drafts.get(URL)).toMatchObject({ kind: 'review', body: 'Looks right.' })
  })

  it('leaves one card in the thread that opens the pull request, however often the draft is revised', async () => {
    drafts.beginReview({ url: URL, number: 7, repoId: 'repo', sessionId: 'session' })
    await tools.draft_review!({ pullRequest: URL, verdict: 'comment', body: 'First pass.', comments: [] })
    await tools.draft_review!({ pullRequest: URL, verdict: 'approve', body: 'Second pass.', comments: [] })
    expect(reviewDrafted).toHaveBeenCalledTimes(1)
    expect(reviewDrafted).toHaveBeenCalledWith('session', { url: URL, number: 7, repoId: 'repo', drafts: 'review' })
  })

  it('asks for the pull request when the thread has no review to draft', async () => {
    drafts.locate = async (_session, reference) => {
      if (!reference) throw new Error('Name the pull request by its link or number; this thread has none linked.')
      return place
    }
    const result = await tools.draft_review!({ verdict: 'comment', body: 'x', comments: [] })
    expect(result.isError).toBe(true)
    expect(reviewDrafted).not.toHaveBeenCalled()
  })

  it("revises the draft: updates a comment by id or line, adds new ones and keeps the person's edits", async () => {
    drafts.beginReview({ url: URL, number: 7, repoId: 'repo', sessionId: 'session' })
    await tools.draft_review!({
      pullRequest: URL,
      verdict: 'comment',
      body: 'First pass.',
      comments: [
        { path: 'a.ts', line: 1, body: 'Rename this.' },
        { path: 'b.ts', line: 2, body: 'Missing test.' },
      ],
    })
    const first = drafts.get(URL)
    if (first?.kind !== 'review') throw new Error('No review drafted')
    const [rename, test] = first.comments
    drafts.edit(first.id, {
      kind: 'review',
      verdict: 'comment',
      body: 'My summary.',
      comments: [
        { id: rename!.id, body: 'Rename this, please.' },
        { id: test!.id, body: test!.body },
      ],
    })
    await tools.draft_review!({
      pullRequest: URL,
      comments: [
        { id: test!.id, path: 'b.ts', line: 2, body: 'Missing a test for the empty case.' },
        { path: 'c.ts', line: 9, body: 'Unused import.' },
      ],
      remove: [],
    })
    const revised = drafts.get(URL)
    expect(revised).toMatchObject({ kind: 'review', verdict: 'comment', body: 'My summary.' })
    expect(revised?.kind === 'review' && revised.comments.map((c) => [c.path, c.body])).toEqual([
      ['a.ts', 'Rename this, please.'],
      ['b.ts', 'Missing a test for the empty case.'],
      ['c.ts', 'Unused import.'],
    ])
    await tools.draft_review!({ pullRequest: URL, comments: [], remove: [rename!.id] })
    expect(drafts.get(URL)?.kind === 'review' && (drafts.get(URL) as { comments: unknown[] }).comments).toHaveLength(2)
  })

  it('a new review thread builds on the draft it finds instead of starting over', async () => {
    drafts.beginReview({ url: URL, number: 7, repoId: 'repo', sessionId: 'session' })
    await tools.draft_review!({ pullRequest: URL, verdict: 'comment', body: 'Kept.', comments: [] })
    const again = drafts.beginReview({ url: URL, number: 7, repoId: 'repo', sessionId: 'session' })
    expect(again).toMatchObject({ body: 'Kept.' })
  })
})

describe('the reviewer’s side of a round', () => {
  type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>
  const tools: Record<string, Handler> = {}
  const text = async (pending: ReturnType<Handler>) => {
    const out = await pending
    return { error: out.isError === true, body: out.content[0]!.text }
  }
  beforeEach(() => {
    // Someone else's pull request: ana opened it, and the person (me) reviewed it.
    place = { ...place, author: 'ana', role: 'reviewer' }
    threads = [
      {
        ...thread('mine'),
        comments: [
          { id: 'mine-c', author: 'me', bot: false, trusted: true, body: 'Handle the empty list.', createdAt: 1 },
          { id: 'mine-r', author: 'ana', bot: false, trusted: true, body: 'Done in the last push.', createdAt: 2 },
        ],
      },
      {
        ...thread('closed'),
        resolved: true,
        comments: [
          { id: 'closed-c', author: 'me', bot: false, trusted: true, body: 'Add a test.', createdAt: 1 },
          { id: 'closed-r', author: 'ana', bot: false, trusted: true, body: 'Not needed.', createdAt: 2 },
        ],
      },
      thread('theirs', 'bo'),
    ]
    drafts.register(
      { registerTool: (name: string, _def: unknown, handler: Handler) => (tools[name] = handler) } as never,
      'session',
    )
  })

  it('answers any thread already on the pull request inside the review, and refuses the author’s outcomes', async () => {
    const fixed = await text(tools.review_reply!({ threadId: 'mine', outcome: 'fixed', reply: 'x', commit: 'abc1234' }))
    expect(fixed.error).toBe(true)
    expect(fixed.body).toContain('do not push fixes')
    const ok = await text(tools.review_reply!({ threadId: 'mine', outcome: 'resolved', reply: 'Thanks!' }))
    expect(JSON.parse(ok.body)).toMatchObject({ recorded: true, role: 'reviewer' })
    // A comment's id names its thread too, and a thread someone else started can be answered.
    const byComment = await text(
      tools.review_reply!({ threadId: 'closed-r', outcome: 'follow-up', reply: 'Please add the test anyway.' }),
    )
    expect(byComment.error).toBe(false)
    await tools.review_reply!({ threadId: 'theirs', outcome: 'question', reply: 'Is this still needed?' })
    const batch = drafts.get(URL)
    if (batch?.kind !== 'review') throw new Error('The answers are not part of the review')
    expect(batch.replies?.map((draft) => [draft.threadId, draft.outcome])).toEqual([
      ['mine', 'resolved'],
      ['closed', 'follow-up'],
      ['theirs', 'question'],
    ])
    expect(batch.threads?.map((entry) => entry.id)).toEqual(['mine', 'closed', 'theirs'])
    const unknown = await text(tools.review_reply!({ threadId: 'nope', outcome: 'resolved', reply: '' }))
    expect(unknown.error).toBe(true)
  })

  it('keeps the review and its answers together, whichever the agent drafts first', async () => {
    await tools.review_reply!({ threadId: 'mine', outcome: 'resolved', reply: '' })
    await tools.draft_review!({
      verdict: 'request-changes',
      body: 'One thing left.',
      comments: [{ path: 'a.ts', line: 3, body: 'This misses the empty case.' }],
    })
    await tools.review_reply!({ threadId: 'closed', outcome: 'follow-up', reply: 'The test is still missing.' })
    const batch = drafts.get(URL)
    if (batch?.kind !== 'review') throw new Error('No review drafted')
    expect(batch).toMatchObject({ verdict: 'request-changes', body: 'One thing left.' })
    expect(batch.comments).toHaveLength(1)
    expect(batch.replies?.map((draft) => draft.threadId)).toEqual(['mine', 'closed'])
    const read = JSON.parse((await text(tools.review_drafts!({}))).body)
    expect(read.replies.map((draft: { where: string }) => draft.where)).toEqual(['src/a.ts:1', 'src/a.ts:1'])
  })

  it('posts the answers in their threads before the review: settled threads resolve, follow-ups reopen', async () => {
    await tools.review_reply!({ threadId: 'mine', outcome: 'resolved', reply: 'Thanks!' })
    await tools.review_reply!({ threadId: 'closed', outcome: 'follow-up', reply: 'Please add the test anyway.' })
    await tools.draft_review!({ verdict: 'request-changes', body: 'The test is still missing.' })
    vi.mocked(replyBatch).mockImplementation(async () => {
      order.push('replies')
      return ['r1', 'r2']
    })
    vi.mocked(submitReview).mockImplementation(async () => {
      order.push('review')
    })
    const batch = drafts.get(URL)
    if (batch?.kind !== 'review') throw new Error('No review drafted')
    await drafts.sendReview(batch.id, {
      verdict: batch.verdict,
      body: batch.body,
      comments: [],
      replies: [{ threadId: 'mine', outcome: 'resolved', reply: 'Thanks, looks good.' }],
    })
    expect(push).not.toHaveBeenCalled()
    expect(vi.mocked(replyBatch).mock.calls[0]![2]).toEqual([
      { threadId: 'mine', body: 'Thanks, looks good.' },
      { threadId: 'closed', body: 'Please add the test anyway.' },
    ])
    expect(resolveThread).toHaveBeenCalledWith('/repo', URL, 'mine')
    expect(setThreadStatus).toHaveBeenCalledWith('/repo', URL, 'closed', 'active')
    expect(order).toEqual(['replies', 'review'])
    expect(vi.mocked(submitReview).mock.calls[0]![2]).toMatchObject({ verdict: 'request-changes' })
    expect(drafts.get(URL)).toBeNull()
  })

  it('resolves a thread with no words, and posts no empty review when only answers were drafted', async () => {
    const reviewed = vi.fn()
    drafts.reviewed = reviewed
    await tools.review_reply!({ threadId: 'mine', outcome: 'resolved', reply: '' })
    const batch = drafts.get(URL)!
    await drafts.sendReview(batch.id, { verdict: 'comment', body: ' ', comments: [] })
    expect(replyBatch).not.toHaveBeenCalled()
    expect(replyToThread).not.toHaveBeenCalled()
    expect(resolveThread).toHaveBeenCalledWith('/repo', URL, 'mine')
    expect(submitReview).not.toHaveBeenCalled()
    expect(drafts.get(URL)).toBeNull()
    expect(reviewed).toHaveBeenCalledWith('session', '/repo', 'repo', URL, 'comment')
  })

  it('keeps the review unposted, with the error beside each answer, when an answer fails', async () => {
    await tools.review_reply!({ threadId: 'mine', outcome: 'question', reply: 'Which push?' })
    await tools.review_reply!({ threadId: 'closed', outcome: 'follow-up', reply: 'Still missing.' })
    await tools.draft_review!({ verdict: 'approve', body: 'Looks good.' })
    vi.mocked(replyBatch).mockRejectedValue(new Error('HTTP 502'))
    const batch = drafts.get(URL)!
    await expect(
      drafts.sendReview(batch.id, { verdict: 'approve', body: 'Looks good.', comments: [] }),
    ).rejects.toThrow('HTTP 502')
    expect(submitReview).not.toHaveBeenCalled()
    expect(setThreadStatus).not.toHaveBeenCalled()
    const kept = drafts.get(URL)
    expect(kept?.id).toBe(batch.id)
    expect(kept?.kind === 'review' && kept.replies?.map((draft) => draft.error)).toEqual(['HTTP 502', 'HTTP 502'])
  })

  it('a round after the author answers lands in the review not posted yet, keeping what the person drafted', async () => {
    await tools.draft_review!({ verdict: 'comment', body: 'Half way.' })
    await tools.review_reply!({ threadId: 'mine', outcome: 'resolved', reply: '' })
    const next = drafts.begin({
      url: URL,
      number: 7,
      repoId: 'repo',
      branch: 'fix',
      sessionId: 'session',
      role: 'reviewer',
      threads: [threads[1]!],
      reviewers: [],
    })
    if (next.kind !== 'review') throw new Error('The round left the review')
    expect(next.body).toBe('Half way.')
    expect(next.threads?.map((entry) => entry.id)).toEqual(['closed', 'mine'])
    expect(next.replies?.map((draft) => draft.threadId)).toEqual(['mine'])
  })

  it('answers drafted as a separate round before reviews carried them become the review’s', async () => {
    ws.setAppState('pull-request-drafts', [
      {
        kind: 'replies',
        id: 'old-round',
        role: 'reviewer',
        url: URL,
        number: 7,
        repoId: 'repo',
        branch: 'fix',
        sessionId: 'session',
        threads: [threads[0]!],
        drafts: [{ threadId: 'mine', outcome: 'resolved', reply: '', commit: null }],
        reviewers: [],
        createdAt: 1,
      },
    ])
    await tools.draft_review!({ verdict: 'approve', body: 'Thanks.' })
    const batch = drafts.get(URL)
    expect(batch?.kind === 'review' && batch.replies?.map((draft) => draft.threadId)).toEqual(['mine'])
  })

  it('posting a drafted review starts following the author’s answers', async () => {
    const reviewed = vi.fn()
    drafts.reviewed = reviewed
    await tools.draft_review!({
      verdict: 'request-changes',
      body: 'Two things.',
      comments: [{ path: 'a.ts', line: 3, startLine: 2, body: 'Simpler:', suggestion: 'return []' }],
      pullRequest: URL,
    })
    const batch = drafts.get(URL)
    if (batch?.kind !== 'review') throw new Error('No review drafted')
    expect(batch.comments[0]).toMatchObject({ startLine: 2, suggestion: 'return []' })
    await drafts.sendReview(batch.id, { verdict: batch.verdict, body: batch.body, comments: batch.comments })
    expect(vi.mocked(submitReview).mock.calls[0]![2].comments[0]).toMatchObject({ suggestion: 'return []' })
    expect(reviewed).toHaveBeenCalledWith('session', '/repo', 'repo', URL, 'request-changes')
  })
})

describe('the author’s side of a round', () => {
  type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>
  const tools: Record<string, Handler> = {}
  beforeEach(() => {
    drafts.register(
      { registerTool: (name: string, _def: unknown, handler: Handler) => (tools[name] = handler) } as never,
      'session',
    )
  })

  it('answers open threads, refuses the reviewer’s outcomes and refuses reviewing its own pull request', async () => {
    const wrong = await tools.review_reply!({ threadId: 't1', outcome: 'resolved', reply: 'ok' })
    expect(wrong.isError).toBe(true)
    expect(wrong.content[0]!.text).toContain('your own pull request')
    const ok = await tools.review_reply!({ threadId: 't1', outcome: 'fixed', reply: 'Renamed.', commit: 'abc1234' })
    expect(JSON.parse(ok.content[0]!.text)).toMatchObject({ recorded: true, role: 'author' })
    const review = await tools.draft_review!({ verdict: 'approve', body: 'LGTM', comments: [], pullRequest: URL })
    expect(review.isError).toBe(true)
    expect(review.content[0]!.text).toContain('cannot review it')
  })

  it('adds a suggested change in the service’s own form, and refuses one where there is none', async () => {
    await tools.review_reply!({ threadId: 't1', outcome: 'no-change', reply: 'Or this?', suggestion: 'const a = 1' })
    const batch = drafts.get(URL)
    expect(batch?.kind === 'replies' && batch.drafts[0]!.reply).toBe('Or this?\n\n```suggestion\nconst a = 1\n```')
    place = { ...place, service: 'bitbucket' }
    const refused = await tools.review_reply!({ threadId: 't2', outcome: 'question', reply: 'x', suggestion: 'y' })
    expect(refused.content[0]!.text).toBe('Bitbucket has no suggested changes.')
  })
})
