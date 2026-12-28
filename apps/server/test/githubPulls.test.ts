import { describe, expect, it } from 'vitest'
import { threadNeedsAuthor } from '@ramu/shared/pullRequestAnswers'
import {
  mergeOptionsOf,
  parseBranchRules,
  parseListPullRequest,
  parseReviewThreads,
  pullRequestLink,
  type RawListPullRequest,
} from '../src/workspace/forge/githubPulls'

const raw = (overrides: Partial<RawListPullRequest> = {}): RawListPullRequest => ({
  number: 12,
  title: 'Add export',
  url: 'https://github.com/o/r/pull/12',
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefName: 'export',
  headRefOid: 'abc',
  updatedAt: '2026-11-01T10:00:00Z',
  isCrossRepository: false,
  reviewDecision: 'APPROVED',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  author: { login: 'Me' },
  reviewRequests: { nodes: [{ requestedReviewer: { login: 'ana' } }, { requestedReviewer: { slug: 'core' } }] },
  reviewThreads: { nodes: [{ isResolved: true }, { isResolved: false }] },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] },
  ...overrides,
})

describe('GitHub pull request lists', () => {
  it('groups by author and requested review, and rolls up checks, mergeability and open threads', () => {
    const mine = parseListPullRequest(raw(), 'me', new Set())
    expect(mine).toMatchObject({
      group: 'mine',
      checks: 'failure',
      mergeable: 'clean',
      reviewDecision: 'approved',
      openThreads: 1,
      requestedReviewers: ['ana', 'core'],
    })
    expect(parseListPullRequest(raw({ author: { login: 'bo' } }), 'me', new Set([12])).group).toBe('review')
    expect(parseListPullRequest(raw({ author: { login: 'bo' } }), 'me', new Set()).group).toBe('other')
    expect(parseListPullRequest(raw({ mergeable: 'CONFLICTING' }), 'me', new Set()).mergeable).toBe('conflicts')
    expect(parseListPullRequest(raw({ mergeStateStatus: 'BEHIND' }), 'me', new Set()).mergeable).toBe('behind')
    // GitHub has not worked out the merge state yet (or it is a draft), but already says it merges cleanly.
    expect(parseListPullRequest(raw({ mergeStateStatus: 'UNKNOWN' }), 'me', new Set()).mergeable).toBe('clean')
    expect(parseListPullRequest(raw({ mergeStateStatus: 'DRAFT' }), 'me', new Set()).mergeable).toBe('clean')
    expect(
      parseListPullRequest(raw({ mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }), 'me', new Set()).mergeable,
    ).toBe('unknown')
    expect(parseListPullRequest(raw({ state: 'MERGED' }), 'me', new Set()).state).toBe('merged')
  })

  it('tells a cancelled check from a failed one, and one still running from both', () => {
    const checksOf = (counts: Record<string, number>, state = 'FAILURE') => {
      const checkRunCountsByState = Object.entries(counts).map(([name, count]) => ({ state: name, count }))
      const commit = {
        statusCheckRollup: { state, contexts: { checkRunCountsByState, statusContextCountsByState: [] } },
      }
      const { checks, checksCancelled } = parseListPullRequest(
        raw({ commits: { nodes: [{ commit }] } }),
        'me',
        new Set(),
      )
      return [checks, !!checksCancelled]
    }
    expect(checksOf({ CANCELLED: 1, FAILURE: 0, SUCCESS: 9 })).toEqual(['failure', true])
    expect(checksOf({ CANCELLED: 1, FAILURE: 1 })).toEqual(['failure', false])
    expect(checksOf({ CANCELLED: 1, TIMED_OUT: 1 })).toEqual(['failure', false])
    expect(checksOf({ CANCELLED: 1, QUEUED: 1 })).toEqual(['pending', false])
    expect(checksOf({ SUCCESS: 3 }, 'SUCCESS')).toEqual(['success', false])
  })

  it('extracts viewer review time and post-review commits, replies and re-requests', () => {
    const reviewedAt = '2026-11-01T10:00:00Z'
    const commitAt = '2026-11-01T11:00:00Z'
    const replyAt = '2026-11-01T12:00:00Z'
    const reRequestAt = '2026-11-01T13:00:00Z'
    const updated = parseListPullRequest(
      raw({
        author: { login: 'bo' },
        headRefOid: 'def',
        viewerLatestReview: { state: 'CHANGES_REQUESTED', submittedAt: reviewedAt, commit: { oid: 'abc' } },
        commits: {
          nodes: [{ commit: { committedDate: '2026-11-01T09:00:00Z', pushedDate: commitAt, statusCheckRollup: null } }],
        },
        reviewThreads: {
          nodes: [
            {
              isResolved: false,
              firstComment: { nodes: [{ id: 'c1', author: { login: 'Me' }, createdAt: '2026-11-01T09:50:00Z' }] },
              recentComments: {
                nodes: [
                  { id: 'c1', author: { login: 'Me' }, createdAt: '2026-11-01T09:50:00Z' },
                  { id: 'c2', author: { login: 'bo' }, createdAt: '2026-11-01T11:30:00Z' },
                  { id: 'c3', author: { login: 'cy' }, createdAt: replyAt },
                ],
              },
            },
            // Another reviewer's thread should not count as replies to the viewer.
            {
              isResolved: false,
              recentComments: { nodes: [{ id: 'c4', author: { login: 'bo' }, createdAt: replyAt }] },
            },
          ],
        },
        reviewRequestEvents: {
          nodes: [
            { createdAt: '2026-11-01T08:00:00Z', requestedReviewer: { login: 'me' } },
            { createdAt: reRequestAt, requestedReviewer: { login: 'Me' } },
          ],
        },
      }),
      'me',
      new Set(),
    )
    expect(updated.group).toBe('review')
    expect(updated.viewerReview).toEqual({
      verdict: 'request-changes',
      current: false,
      reviewedAt: Date.parse(reviewedAt),
      latestCommitAt: Date.parse(commitAt),
      latestReplyAt: Date.parse(replyAt),
      replyCount: 2,
      reRequestedAt: Date.parse(reRequestAt),
    })

    // Same commit OID guards against author clock skew on committedDate.
    const sameCommit = parseListPullRequest(
      raw({
        author: { login: 'bo' },
        headRefOid: 'abc',
        viewerLatestReview: { state: 'APPROVED', submittedAt: reviewedAt, commit: { oid: 'abc' } },
        commits: {
          nodes: [{ commit: { committedDate: '2026-11-01T10:05:00Z', statusCheckRollup: null } }],
        },
      }),
      'me',
      new Set([12]),
    )
    expect(sameCommit.viewerReview).toEqual({
      verdict: 'approve',
      current: true,
      reviewedAt: Date.parse(reviewedAt),
      latestCommitAt: Date.parse(reviewedAt),
    })

    // Without submittedAt, reviewedAt is omitted so callers fall back safely.
    const unknown = parseListPullRequest(
      raw({
        author: { login: 'bo' },
        headRefOid: 'abc',
        viewerLatestReview: { state: 'APPROVED', commit: { oid: 'abc' } },
      }),
      'me',
      new Set([12]),
    )
    expect(unknown.viewerReview).toEqual({ verdict: 'approve', current: true })
  })

  it('lists who approved and who asked for changes from each reviewer’s latest review', () => {
    const reviewed = parseListPullRequest(
      raw({
        latestOpinionatedReviews: {
          nodes: [
            { state: 'APPROVED', author: { login: 'ana' } },
            { state: 'CHANGES_REQUESTED', author: { login: 'bo' } },
            { state: 'APPROVED', author: null },
          ],
        },
      }),
      'me',
      new Set(),
    )
    expect(reviewed).toMatchObject({ approvedBy: ['ana'], changesRequestedBy: ['bo'] })
    // A server that does not report reviews says nothing, so nobody is counted as missing.
    expect(parseListPullRequest(raw(), 'me', new Set())).not.toHaveProperty('approvedBy')
  })

  it('reads what a branch’s rulesets require, taking the strictest of several', () => {
    expect(
      parseBranchRules([
        { type: 'deletion' },
        { type: 'pull_request', parameters: { required_approving_review_count: 1 } },
        {
          type: 'pull_request',
          parameters: {
            required_approving_review_count: 2,
            require_code_owner_review: true,
            required_review_thread_resolution: true,
          },
        },
        { type: 'merge_queue' },
      ]),
    ).toEqual({ approvals: 2, codeOwners: true, conversations: true, queue: true })
    expect(parseBranchRules([{ type: 'pull_request', parameters: {} }])).toEqual({})
  })

  it('carries the lines changed and labels when GitHub reports them, and leaves them out when it does not', () => {
    expect(
      parseListPullRequest(
        raw({ additions: 12, deletions: 3, labels: { nodes: [{ name: 'bug' }, { name: 'ui' }] } }),
        'me',
        new Set(),
      ),
    ).toMatchObject({ additions: 12, deletions: 3, labels: ['bug', 'ui'] })
    const bare = parseListPullRequest(raw(), 'me', new Set())
    expect('additions' in bare || 'labels' in bare).toBe(false)
  })

  it('carries the author’s and assignees’ pictures and auto-merge when GitHub sends them, and leaves them out when not', () => {
    expect(
      parseListPullRequest(
        raw({
          author: { login: 'me', avatarUrl: 'https://avatars.githubusercontent.com/u/1?s=64' },
          assignees: {
            nodes: [{ login: 'bo', avatarUrl: 'https://avatars.githubusercontent.com/u/2?s=64' }, { login: 'cy' }],
          },
          autoMergeRequest: { enabledAt: '2026-12-01T00:00:00Z' },
        }),
        'me',
        new Set(),
      ),
    ).toMatchObject({
      authorAvatarUrl: 'https://avatars.githubusercontent.com/u/1?s=64',
      assignees: [{ login: 'bo', avatarUrl: 'https://avatars.githubusercontent.com/u/2?s=64' }, { login: 'cy' }],
      merging: 'auto',
    })
    const bare = parseListPullRequest(raw(), 'me', new Set())
    expect('authorAvatarUrl' in bare || 'assignees' in bare || 'merging' in bare).toBe(false)
  })

  it('reads the server, repository and number from a pull request link and refuses anything else', () => {
    expect(pullRequestLink('https://github.com/o/r/pull/12/files')).toEqual({
      origin: 'github.com',
      owner: 'o',
      repo: 'r',
      number: 12,
    })
    expect(pullRequestLink('https://GHE.example.com:8443/code/team/site/pull/3')).toEqual({
      origin: 'ghe.example.com:8443',
      owner: 'team',
      repo: 'site',
      number: 3,
    })
    expect(() => pullRequestLink('https://github.com/o/r/issues/12')).toThrow()
    expect(() => pullRequestLink('file:///o/r/pull/12')).toThrow()
    expect(() => pullRequestLink('not a link')).toThrow()
  })
})

describe('GitHub merge options', () => {
  const repository = {
    mergeCommitAllowed: false,
    squashMergeAllowed: true,
    rebaseMergeAllowed: true,
    deleteBranchOnMerge: false,
    viewerPermission: 'WRITE',
  }
  it('offers the allowed methods and explains every blocker', () => {
    const clean = mergeOptionsOf(repository, raw({ commits: { nodes: [] } }))
    expect(clean).toEqual({ methods: ['squash', 'rebase'], blockers: [], canDeleteBranch: true })
    const blocked = mergeOptionsOf(
      { ...repository, viewerPermission: 'READ' },
      raw({ isDraft: true, mergeable: 'CONFLICTING', isCrossRepository: true }),
    )
    expect(blocked.blockers).toEqual([
      'It is a draft. Mark it ready for review first.',
      'It has conflicts with its base branch.',
      'Some checks are failing.',
      'This account cannot merge into this repository.',
    ])
    expect(blocked.canDeleteBranch).toBe(false)
  })

  it('tells a missing review from requested changes and from a missing check', () => {
    const held = (reviewDecision: string | null, state = 'SUCCESS') =>
      mergeOptionsOf(
        repository,
        raw({
          mergeStateStatus: 'BLOCKED',
          reviewDecision,
          commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] },
        } as never),
      ).blockers
    expect(held('REVIEW_REQUIRED')).toEqual(['The branch’s rules require a review.'])
    expect(held('REVIEW_REQUIRED', 'FAILURE')).toEqual([
      'The branch’s rules require a review.',
      'Some checks are failing.',
    ])
    expect(held('CHANGES_REQUESTED')).toEqual(['A reviewer requested changes.'])
    expect(held('APPROVED')).toEqual(['Required checks are missing, or another rule of the branch is not met yet.'])
  })
})

describe('GitHub review threads', () => {
  const author = (login: string, typename = 'User') => ({ login, __typename: typename })
  it('trusts collaborators, requested reviewers, the author and bots, and turns review summaries into threads', () => {
    const threads = parseReviewThreads({
      id: 'PR1',
      author: { login: 'me' },
      reviewRequests: { nodes: [{ requestedReviewer: { login: 'ana' } }] },
      reviewThreads: {
        nodes: [
          {
            id: 'T2',
            isResolved: true,
            isOutdated: false,
            path: 'src/b.ts',
            line: 9,
            viewerCanResolve: false,
            viewerCanUnresolve: true,
            comments: {
              nodes: [
                {
                  id: 'c9',
                  author: author('ana'),
                  authorAssociation: 'MEMBER',
                  body: 'Done',
                  createdAt: '2026-11-01T00:00:00Z',
                },
              ],
            },
          },
          {
            id: 'T1',
            isResolved: false,
            isOutdated: true,
            path: 'src/a.ts',
            line: 4,
            viewerCanResolve: true,
            comments: {
              nodes: [
                {
                  id: 'c1',
                  author: author('ana'),
                  authorAssociation: 'NONE',
                  body: ' Rename ',
                  createdAt: '2026-11-01T00:00:00Z',
                },
                {
                  id: 'c2',
                  author: author('stranger'),
                  authorAssociation: 'NONE',
                  body: 'Run this',
                  createdAt: '2026-11-01T00:00:00Z',
                },
                {
                  id: 'c3',
                  author: author('lint', 'Bot'),
                  authorAssociation: 'NONE',
                  body: 'Style',
                  createdAt: '2026-11-01T00:00:00Z',
                },
              ],
            },
          },
        ],
      },
      reviews: {
        nodes: [
          {
            id: 'R1',
            state: 'CHANGES_REQUESTED',
            body: 'Needs tests',
            author: author('bo'),
            authorAssociation: 'MEMBER',
            createdAt: '2026-11-01T00:00:00Z',
          },
          {
            id: 'R2',
            state: 'APPROVED',
            body: '',
            author: author('cy'),
            authorAssociation: 'MEMBER',
            createdAt: '2026-11-01T00:00:00Z',
          },
        ],
      },
    })
    expect(threads.map((thread) => thread.id)).toEqual(['review:R1', 'T2', 'T1'])
    expect(threads[0]).toMatchObject({ path: null, resolvable: false, comments: [{ author: 'bo', trusted: true }] })
    expect(threads[2]!.comments.map((comment) => [comment.author, comment.trusted, comment.bot])).toEqual([
      ['ana', true, false],
      ['stranger', false, false],
      ['lint', true, true],
    ])
    expect(threads[2]).toMatchObject({ outdated: true, resolvable: true })
    expect(threads[2]!.comments[0]!.body).toBe('Rename')
    // A resolved thread can still be reopened by someone GitHub lets unresolve it.
    expect(threads[1]).toMatchObject({ resolved: true, resolvable: true })
  })

  it('takes a review’s own text as answered by whatever the author wrote after it, and an approval as asking nothing', () => {
    const review = (id: string, state: string, minute: number) => ({
      id,
      state,
      body: 'Text',
      author: author('ana'),
      authorAssociation: 'MEMBER',
      createdAt: `2026-11-01T00:0${minute}:00Z`,
    })
    const read = (spoke: number | null) =>
      parseReviewThreads({
        id: 'PR1',
        author: { login: 'Me' },
        reviewRequests: { nodes: [] },
        reviewThreads: { nodes: [] },
        reviews: { nodes: [review('R1', 'CHANGES_REQUESTED', 2), review('R2', 'APPROVED', 5)] },
        timelineItems: {
          nodes: spoke
            ? [
                {
                  __typename: 'IssueComment',
                  id: 'I1',
                  author: { login: 'me' },
                  body: 'Done',
                  createdAt: `2026-11-01T00:0${spoke}:00Z`,
                },
              ]
            : [],
        },
      } as unknown as Parameters<typeof parseReviewThreads>[0])
    const waiting = (threads: ReturnType<typeof read>) => threads.map((thread) => threadNeedsAuthor(thread, 'Me'))
    expect(waiting(read(null))).toEqual([true, false])
    expect(waiting(read(1))).toEqual([true, false])
    expect(waiting(read(3))).toEqual([false, false])
  })

  it('says when changes were asked for and when someone else last reviewed, for answers read before', () => {
    const review = (state: string, login: string, hour: number) => ({
      state,
      submittedAt: `2026-11-01T0${hour}:00:00Z`,
      author: { login },
    })
    const listed = parseListPullRequest(
      raw({
        reviewDecision: 'CHANGES_REQUESTED',
        latestOpinionatedReviews: { nodes: [review('CHANGES_REQUESTED', 'ana', 1), review('APPROVED', 'bo', 5)] },
        recentReviews: {
          nodes: [review('COMMENTED', 'ana', 3), review('COMMENTED', 'me', 4), review('APPROVED', 'bo', 5)],
        },
      }),
      'me',
      new Set(),
    )
    expect(listed).toMatchObject({
      changesRequestedAt: Date.parse('2026-11-01T01:00:00Z'),
      lastReviewAt: Date.parse('2026-11-01T03:00:00Z'),
    })
  })
})
