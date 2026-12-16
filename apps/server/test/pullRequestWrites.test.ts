import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { PullRequestWrites, isDecision, undoOf, unsupportedWrite } from '../src/background/pullRequestWrites'
import * as forge from '../src/workspace/forge'
import { git } from '../src/workspace/git'

vi.mock('../src/workspace/git', () => ({ git: vi.fn() }))
vi.mock('../src/workspace/forge', () => ({
  listPullRequests: vi.fn(),
  pullRequestStatus: vi.fn(),
  serviceOf: vi.fn(),
  repositoryAccount: vi.fn(),
  commentOnPullRequest: vi.fn(),
  deleteComment: vi.fn(),
  submitReview: vi.fn(),
  setThreadStatus: vi.fn(),
  pullRequestAction: vi.fn(),
  reviewThreads: vi.fn(),
  pullRequestConversation: vi.fn(),
  replyToThread: vi.fn(),
  replyBatch: vi.fn(),
  reactToComment: vi.fn(),
}))

const URL = 'https://github.com/o/r/pull/7'
let db: Db, ws: Workspace, writes: PullRequestWrites
let session: AgentSessionInfo
let events: AgentEvent[]
const guard = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  db = openDb(':memory:')
  ws = new Workspace(db, '/tmp/ramu-pr-writes-test')
  const binding = { cwd: '/repo', repoId: 'repo', repoName: 'r' }
  vi.spyOn(ws, 'listBindings').mockReturnValue([binding] as ReturnType<Workspace['listBindings']>)
  vi.spyOn(ws, 'getBinding').mockReturnValue(binding as ReturnType<Workspace['getBinding']>)
  session = {
    id: 'session',
    taskId: 'task',
    covers: ['/repo'],
    settings: { access: 'auto' },
  } as unknown as AgentSessionInfo
  events = [{ kind: 'user', text: 'approve it and say thanks', at: 1 }]
  const agents = {
    get: () => session,
    events: () => events,
    eventsOfKinds: (_id: string, kinds: readonly AgentEvent['kind'][]) =>
      events.filter((event) => kinds.includes(event.kind)),
    pullRequestWritesShown: (_id: string, cardId: string) => events.push({ kind: 'pull-request-writes', cardId }),
  } as unknown as AgentService
  writes = new PullRequestWrites(ws, agents, () => {}, guard)
  vi.mocked(git).mockResolvedValue('origin\tgit@github.com:o/r.git (push)\n')
  vi.mocked(forge.serviceOf).mockResolvedValue('github')
  vi.mocked(forge.repositoryAccount).mockResolvedValue({
    origin: 'github.com',
    login: 'me',
    source: 'cli',
    ambiguous: false,
  })
  vi.mocked(forge.pullRequestStatus).mockResolvedValue({
    availability: 'ready',
    pullRequest: { number: 7, title: 'Fix', url: URL, state: 'open' } as never,
  })
  vi.mocked(forge.commentOnPullRequest).mockResolvedValue('IC_1')
  // Someone else's pull request unless a test says otherwise: ana opened it, the person (me) reviews it.
  othersPullRequest()
  vi.mocked(forge.reviewThreads).mockResolvedValue([])
  vi.mocked(forge.pullRequestConversation).mockResolvedValue([])
})

function othersPullRequest() {
  vi.mocked(forge.listPullRequests).mockResolvedValue({
    availability: 'ready',
    viewer: 'me',
    pullRequests: [{ number: 7, url: URL, author: 'ana', group: 'review' } as never],
  })
}

function ownPullRequest() {
  vi.mocked(forge.listPullRequests).mockResolvedValue({
    availability: 'ready',
    viewer: 'me',
    pullRequests: [{ number: 7, url: URL, author: 'me', group: 'mine' } as never],
  })
}
afterEach(() => db.close())

it('keeps writes from one turn in one card and posts nothing until the person posts', async () => {
  const approval = await writes.request('session', URL, { kind: 'review', verdict: 'approve', body: '', comments: [] })
  const thanks = await writes.request('session', '#7', { kind: 'comment', body: 'Thanks!' })
  expect(approval.state).toBe('waiting')
  expect(thanks.cardId).toBe(approval.cardId)
  expect(events.filter((event) => event.kind === 'pull-request-writes')).toHaveLength(1)
  expect(forge.submitReview).not.toHaveBeenCalled()
  expect(forge.commentOnPullRequest).not.toHaveBeenCalled()
  const card = await writes.post(approval.cardId)
  expect(guard).toHaveBeenCalledWith('task', '/repo', 'Posting on this pull request')
  expect(card.items.map((item) => item.state)).toEqual(['posted', 'posted'])
  // A second Post never sends what already went out.
  await writes.post(approval.cardId)
  expect(forge.commentOnPullRequest).toHaveBeenCalledTimes(1)
})

it('on the person’s own pull request, posts writes at once in Full access, merges included, and offers Undo', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  const reply = await writes.request('session', URL, { kind: 'comment', body: 'Fixed in the last commit.' })
  const merge = await writes.request('session', URL, {
    kind: 'action',
    action: { kind: 'merge', method: 'squash', deleteBranch: true },
  })
  expect(reply).toMatchObject({ state: 'posted', role: 'author' })
  expect(merge.state).toBe('posted')
  const card = writes.get(reply.cardId)!
  const posted = card.items.find((item) => item.state === 'posted')!
  expect(posted.undoable).toBe(true)
  const undone = await writes.undo(card.id, posted.id)
  expect(forge.deleteComment).toHaveBeenCalledWith('/repo', URL, 'IC_1')
  expect(undone.items.find((item) => item.id === posted.id)?.state).toBe('undone')
})

it('keeps turning on auto-merge waiting for the person, like every decision', async () => {
  const auto = { kind: 'action', action: { kind: 'auto-merge', method: 'squash', deleteBranch: true } } as const
  expect((await writes.request('session', URL, auto)).state).toBe('waiting')
  expect(forge.pullRequestAction).not.toHaveBeenCalled()
})

it('keeps something Ramu drafted waiting for Post, even in Full access', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  const cardId = await writes.propose('session', URL, { kind: 'comment', body: '@ana ready for review.' })
  expect(forge.commentOnPullRequest).not.toHaveBeenCalled()
  expect(writes.get(cardId)!.items).toMatchObject([{ state: 'waiting', write: { body: '@ana ready for review.' } }])
  await writes.post(cardId)
  expect(forge.commentOnPullRequest).toHaveBeenCalledOnce()
})

it('posts nothing when the identity check stops it', async () => {
  const { cardId } = await writes.request('session', URL, { kind: 'comment', body: 'Hello' })
  guard.mockRejectedValueOnce(new Error('Posting would act as Personal'))
  await expect(writes.post(cardId)).rejects.toThrow(/Personal/)
  expect(forge.commentOnPullRequest).not.toHaveBeenCalled()
  expect(writes.get(cardId)!.items[0]!.state).toBe('waiting')
})

it('keeps a failed write in the card with its error', async () => {
  vi.mocked(forge.commentOnPullRequest).mockRejectedValueOnce(new Error('Locked conversation'))
  const { cardId } = await writes.request('session', URL, { kind: 'comment', body: 'Hello' })
  const card = await writes.post(cardId)
  expect(card.items[0]).toMatchObject({ state: 'failed', error: 'Locked conversation' })
})

it('refuses what a service lacks in words the agent can repeat', async () => {
  expect(unsupportedWrite('bitbucket', { kind: 'update', update: { labels: { add: ['bug'], remove: [] } } })).toBe(
    'Bitbucket has no labels.',
  )
  expect(unsupportedWrite('azure', { kind: 'react', commentId: '1/2', reaction: 'heart', remove: false })).toMatch(
    /thumbs-up/,
  )
  expect(unsupportedWrite('github', { kind: 'comment', body: 'x' })).toBeNull()
  vi.mocked(forge.serviceOf).mockResolvedValue('bitbucket')
  vi.mocked(git).mockResolvedValue('origin\tgit@bitbucket.org:o/r.git (push)\n')
  await expect(
    writes.request('session', 'https://bitbucket.org/o/r/pull-requests/7', {
      kind: 'update',
      update: { labels: { add: ['bug'], remove: [] } },
    }),
  ).rejects.toThrow('Bitbucket has no labels.')
})

it('treats approvals, merges, closing and base changes as decisions, and knows how to take writes back', () => {
  expect(isDecision({ kind: 'review', verdict: 'approve', body: '', comments: [] })).toBe(true)
  expect(isDecision({ kind: 'review', verdict: 'comment', body: '', comments: [] })).toBe(false)
  expect(isDecision({ kind: 'action', action: { kind: 'merge', method: 'squash', deleteBranch: true } })).toBe(true)
  expect(isDecision({ kind: 'action', action: { kind: 'ready' } })).toBe(false)
  expect(isDecision({ kind: 'update', update: { base: 'main' } })).toBe(true)
  expect(isDecision({ kind: 'update', update: { title: 'New' } })).toBe(false)
  const item = { id: 'i', decision: false, state: 'posted' as const, at: 0 }
  expect(undoOf({ ...item, write: { kind: 'thread-status', threadId: 't', status: 'resolved' } })).toEqual({
    kind: 'thread-status',
    threadId: 't',
    status: 'active',
  })
  expect(undoOf({ ...item, write: { kind: 'reviewers', add: ['bob'], remove: [] } })).toEqual({
    kind: 'reviewers',
    add: [],
    remove: ['bob'],
  })
  expect(undoOf({ ...item, write: { kind: 'action', action: { kind: 'ready' } } })).toBeNull()
})

it('refuses a suggested change on the old version of a line', () => {
  expect(
    unsupportedWrite('github', {
      kind: 'line-comment',
      comment: { path: 'a.ts', line: 3, side: 'old', body: 'x', suggestion: 'y' },
    }),
  ).toMatch(/new version/)
})

it('finds a repository cloned into the folder a thread covers', async () => {
  const nested = { cwd: '/workspace/backend', repoId: 'backend', repoName: 'backend' }
  vi.mocked(ws.listBindings).mockReturnValue([
    { cwd: '/workspace', repoId: 'folder', repoName: 'workspace', notGit: true },
    nested,
  ] as ReturnType<Workspace['listBindings']>)
  session.covers = ['/workspace']
  const { cardId } = await writes.request('session', URL, { kind: 'comment', body: 'Fixed.' })
  expect(writes.get(cardId)!.items[0]).toMatchObject({ state: 'waiting' })
  session.covers = ['/work']
  await expect(writes.request('session', URL, { kind: 'comment', body: 'Fixed.' })).rejects.toThrow(/no Git repository/)
})

it('posts words on someone else’s pull request at once in Full access, and waits for Post in other modes', async () => {
  session.settings.access = 'full'
  vi.mocked(forge.reviewThreads).mockResolvedValue([
    {
      id: 'T1',
      path: 'a.ts',
      line: 3,
      outdated: false,
      resolved: false,
      resolvable: true,
      comments: [{ id: 'C1', author: 'me', bot: false, trusted: true, body: 'Rename?', createdAt: 1 }],
    },
  ])
  const comment = await writes.request('session', URL, { kind: 'comment', body: 'Looks good overall.' })
  const reply = await writes.request('session', URL, { kind: 'reply', threadId: 'T1', body: 'Thanks, resolved.' })
  const review = await writes.request('session', URL, {
    kind: 'review',
    verdict: 'comment',
    body: 'Two nits.',
    comments: [],
  })
  expect([comment, reply, review].map((entry) => [entry.state, entry.role])).toEqual([
    ['posted', 'reviewer'],
    ['posted', 'reviewer'],
    ['posted', 'reviewer'],
  ])
  expect(forge.commentOnPullRequest).toHaveBeenCalledTimes(1)
  expect(forge.replyToThread).toHaveBeenCalled()
  session.settings.access = 'auto'
  const waiting = await writes.request('session', URL, { kind: 'comment', body: 'One more thought.' })
  expect(waiting.state).toBe('waiting')
  session.settings.access = 'full'
  // Resolving goes at once, by a comment's id too.
  const resolved = await writes.request('session', URL, { kind: 'thread-status', threadId: 'C1', status: 'resolved' })
  expect(resolved.state).toBe('posted')
  expect(forge.setThreadStatus).toHaveBeenCalledWith('/repo', URL, 'T1', 'resolved')
  expect(writes.get(comment.cardId)!.role).toBe('reviewer')
})

it('a comment on the person’s own pull request posts in Full access, whatever it holds', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  const outcome = await writes.request('session', URL, {
    kind: 'comment',
    body: 'Use token ghp_abcdefghijklmnopqrstuvwxyz0123456789 for CI',
  })
  expect(outcome.state).toBe('posted')
  expect(forge.commentOnPullRequest).toHaveBeenCalledTimes(1)
})

it('refuses approving or requesting changes on the person’s own pull request', async () => {
  ownPullRequest()
  await expect(
    writes.request('session', URL, { kind: 'review', verdict: 'approve', body: '', comments: [] }),
  ).rejects.toThrow('You cannot approve your own pull request')
  await expect(
    writes.request('session', URL, { kind: 'review', verdict: 'request-changes', body: 'x', comments: [] }),
  ).rejects.toThrow('You cannot request changes on your own pull request')
  await expect(writes.request('session', URL, { kind: 'withdraw-review' })).rejects.toThrow(/no review of yours/)
})

it('never posts twice on a retry: the same write soon after is the earlier one', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  const first = await writes.request('session', URL, { kind: 'comment', body: 'CI is green.' })
  const again = await writes.request('session', URL, { kind: 'comment', body: 'CI is green.' })
  expect(first.state).toBe('posted')
  expect(again).toMatchObject({ state: 'posted', duplicate: true, cardId: first.cardId })
  expect(forge.commentOnPullRequest).toHaveBeenCalledTimes(1)
})

it('reports a reply already on the thread instead of posting it again, and names unknown ids clearly', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  vi.mocked(forge.reviewThreads).mockResolvedValue([
    {
      id: 'T1',
      path: 'a.ts',
      line: 3,
      outdated: false,
      resolved: false,
      resolvable: true,
      comments: [
        { id: 'C1', author: 'ana', bot: false, trusted: true, body: 'Rename?', createdAt: 1 },
        { id: 'C2', author: 'me', bot: false, trusted: true, body: 'Done.', createdAt: Date.now() - 1_000 },
      ],
    },
  ])
  const outcome = await writes.request('session', URL, { kind: 'reply', threadId: 'T1', body: 'Done.' })
  expect(outcome).toMatchObject({ state: 'posted', duplicate: true })
  expect(forge.replyToThread).not.toHaveBeenCalled()
  expect(writes.postedIds(URL)).toEqual(['C2'])
  await expect(writes.request('session', URL, { kind: 'reply', threadId: 'nope', body: 'Hi' })).rejects.toThrow(
    'Pull request #7 has no review thread or comment nope. Use a threadId or commentId from pull_request_threads.',
  )
})

it('sends several replies together and remembers every id as Ramu’s', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  const thread = (id: string) => ({
    id,
    path: 'a.ts',
    line: 1,
    outdated: false,
    resolved: false,
    resolvable: true,
    comments: [{ id: `${id}-c`, author: 'ana', bot: false, trusted: true, body: 'Why?', createdAt: 1 }],
  })
  vi.mocked(forge.reviewThreads).mockResolvedValue([thread('T1'), thread('T2')])
  vi.mocked(forge.replyBatch).mockResolvedValue(['R1', 'R2'])
  const outcome = await writes.request('session', URL, {
    kind: 'replies',
    replies: [
      { threadId: 'T1-c', body: 'Because of X.' },
      { threadId: 'T2', body: 'Because of Y.' },
    ],
  })
  expect(outcome.state).toBe('posted')
  expect(forge.replyBatch).toHaveBeenCalledWith('/repo', URL, [
    { threadId: 'T1', body: 'Because of X.' },
    { threadId: 'T2', body: 'Because of Y.' },
  ])
  expect(writes.postedIds(URL)).toEqual(['R1', 'R2'])
  await expect(
    writes.request('session', URL, {
      kind: 'replies',
      replies: [
        { threadId: 'T1', body: 'a' },
        { threadId: 'T1-c', body: 'b' },
      ],
    }),
  ).rejects.toThrow('Two replies go to the same thread')
})

it('takes the thread’s one linked pull request when none is named', async () => {
  await expect(writes.request('session', undefined, { kind: 'comment', body: 'Hi' })).rejects.toThrow(/none linked/)
  writes.linked = () => [URL, 'https://github.com/o/r/pull/8']
  await expect(writes.request('session', undefined, { kind: 'comment', body: 'Hi' })).rejects.toThrow(
    /2 linked pull requests/,
  )
  writes.linked = () => [URL]
  const outcome = await writes.request('session', undefined, { kind: 'comment', body: 'Hi' })
  expect(writes.get(outcome.cardId)!.url).toBe(URL)
})

it('follows the author’s answers after a review of someone else’s pull request goes out', async () => {
  const reviewed = vi.fn()
  writes.reviewed = reviewed
  const { cardId } = await writes.request('session', URL, {
    kind: 'review',
    verdict: 'comment',
    body: 'Nits.',
    comments: [],
  })
  await writes.post(cardId)
  expect(forge.submitReview).toHaveBeenCalled()
  expect(reviewed).toHaveBeenCalledWith('session', '/repo', 'repo', URL, 'comment')
})

it('knows the person’s own pull request before the service’s list has it', async () => {
  vi.mocked(forge.listPullRequests).mockResolvedValue({ availability: 'ready', viewer: 'me', pullRequests: [] })
  vi.mocked(forge.pullRequestStatus).mockResolvedValue({
    availability: 'ready',
    pullRequest: { number: 7, title: 'Fix', url: URL, state: 'open', author: 'me' } as never,
  })
  expect(await writes.request('session', URL, { kind: 'comment', body: 'Hi' })).toMatchObject({ role: 'author' })
})

it('shows a merge Ramu holds as not merged yet, and stops it on dismiss', async () => {
  ownPullRequest()
  session.settings.access = 'full'
  const wait = {
    id: 'w',
    url: URL,
    state: 'waiting',
    method: 'merge',
    deleteBranch: false,
    note: { text: 'Waiting for the checks to finish.' },
  } as const
  let kept: typeof wait | null = wait
  writes.merges = {
    act: async () => wait,
    current: () => kept,
    cancel: () => {
      kept = null
      writes.held({ ...wait, state: 'cancelled' })
    },
  } as never
  const result = await writes.request('session', URL, {
    kind: 'action',
    action: { kind: 'auto-merge', method: 'merge', deleteBranch: false },
  })
  expect(result.held).toMatch(/^Not merged yet/)
  const card = writes.get(result.cardId)!
  const dismissed = writes.dismiss(card.id, [card.items[0]!.id])
  expect(kept).toBeNull()
  expect(dismissed.items[0]!.state).toBe('dismissed')
})
