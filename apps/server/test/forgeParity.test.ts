import { describe, expect, it } from 'vitest'
import { PULL_REQUEST_SUPPORT, unsupportedPullRequestText } from '@ramu/shared/pullRequestSupport'
import type { ForgeService } from '@ramu/shared/types'
import { forgeAdapter } from '../src/workspace/forge/adapter'
import { parseDiscussions } from '../src/workspace/forge/gitlab'
import { unsupportedWrite } from '../src/background/pullRequestWrites'
import '../src/workspace/forge'

const SERVICES: ForgeService[] = ['github', 'gitlab', 'bitbucket', 'azure']

describe('every service answers the same review calls', () => {
  it('has an adapter with every thread, reply and review call', () => {
    for (const service of SERVICES) {
      const adapter = forgeAdapter(service)
      for (const call of [
        'reviewThreads',
        'replyToThread',
        'resolveThread',
        'setThreadStatus',
        'submitReview',
        'withdrawReview',
        'comment',
        'lineComment',
        'editComment',
        'deleteComment',
        'conversation',
      ] as const)
        expect(typeof adapter[call], `${service} ${call}`).toBe('function')
    }
    // Only GitHub sends several replies as one review; the others go one by one through the shared fallback.
    expect(SERVICES.filter((service) => forgeAdapter(service).replyBatch)).toEqual(['github'])
  })

  it('refuses what a service lacks with one sentence per service, never a silent no-op', () => {
    const suggestion = {
      kind: 'line-comment' as const,
      comment: { path: 'a.ts', line: 1, body: 'x', suggestion: 'y' },
    }
    expect(SERVICES.map((service) => unsupportedWrite(service, suggestion))).toEqual([
      null,
      null,
      'Bitbucket has no suggested changes.',
      null,
    ])
    expect(
      SERVICES.map((service) =>
        unsupportedWrite(service, { kind: 'review', verdict: 'request-changes', body: 'x', comments: [] }),
      ),
    ).toEqual([null, null, null, null])
    // Approving with suggestions and rejecting are Azure DevOps votes; elsewhere they are refused in words.
    expect(
      SERVICES.map((service) =>
        unsupportedWrite(service, { kind: 'review', verdict: 'reject', body: 'x', comments: [] }),
      ),
    ).toEqual(['GitHub has no “reject” vote.', 'GitLab has no “reject” vote.', 'Bitbucket has no “reject” vote.', null])
    // Replying, resolving and reopening work everywhere, from either side.
    for (const service of SERVICES)
      for (const capability of ['reply', 'resolve', 'unresolve', 'comment', 'line-comment'] as const)
        expect(PULL_REQUEST_SUPPORT[service][capability], `${service} ${capability}`).toBe(true)
    expect(unsupportedPullRequestText('azure', 'assignees')).toBe('Azure DevOps has no assignees.')
  })
})

describe('outdated threads keep where they were written', () => {
  it('GitLab keeps the line and commit a discussion was written on', () => {
    const [thread] = parseDiscussions(
      [
        {
          id: 'd1',
          notes: [
            {
              id: 1,
              body: 'Rename',
              author: { id: 2, username: 'ana' } as never,
              resolvable: true,
              resolved: false,
              position: { new_path: 'a.ts', new_line: 12, head_sha: 'abc' },
            },
          ],
        },
      ],
      { author: { username: 'me' } as never, reviewers: [] },
      new Set(),
    )
    expect(thread).toMatchObject({ path: 'a.ts', line: 12, originalLine: 12, originalCommit: 'abc' })
  })
})
