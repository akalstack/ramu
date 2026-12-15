import { describe, expect, it } from 'vitest'
import type { PullRequestStage, PullRequestSummary, RepositoryPullRequests } from '../src/types'
import {
  pullRequestBadgeSummary,
  pullRequestBadges,
  taskPullRequestState,
  type PullRequestStateView,
} from '../src/pullRequestState'
import { translate } from '../src/i18n'
import { indonesian } from '../src/locales/id'
import {
  PULL_REQUEST_REVIEW_STAGE_LABEL,
  PULL_REQUEST_REVIEW_STAGE_TONE,
  headMoved,
  viewedNow,
  viewedOnService,
  DEFAULT_PULL_REQUEST_LIST_PREFS,
  diffLineMatches,
  dismissedApprovals,
  groupPullRequestRows,
  pullRequestNeedsReviewer,
  pullRequestReviewStage,
  pullRequestRowDetail,
  pullRequestStageDetail,
  pullRequestWaiting,
  pullRequestWaitingDetail,
  pullRequestWaitingLine,
  groupPullRequests,
  inPullRequestFilter,
  isCustomizedPullRequestListPrefs,
  parsePullRequestListPrefs,
  pullRequestGroupOf,
  pullRequestNeedsYou,
  pullRequestRepoDisplay,
  pullRequestReviewFollowUp,
  pullRequestRowTime,
  matchesPullRequest,
  matchesPullRequestFile,
  matchesPullRequestRow,
  matchesReviewThread,
  mergedPullRequestRows,
  inOutsidePlace,
  outsideCloneUrl,
  outsidePlace,
  outsideRepoId,
  outsideRepository,
  pullRequestGlyph,
  pullRequestMergeOffer,
  pullRequestRows,
  shownReviewThreads,
  pullRequestRef,
  pullRequestStage,
  sortPullRequestRows,
} from '../src/pullRequests'

const pr = (overrides: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 4,
  title: 'Add CSV export',
  url: 'https://example.com/pull/4',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'csv-export',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: 'success',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 1,
  ...overrides,
})

/** The service's fields of a pull request in each stage. */
const STAGE_FIELDS: Record<PullRequestStage, Partial<PullRequestSummary>> = {
  'replies-ready': {},
  'agent-working': {},
  conflicts: { mergeable: 'conflicts' },
  'checks-failing': { checks: 'failure' },
  'changes-requested': { reviewDecision: 'changes-requested' },
  draft: { draft: true, checks: null, reviewDecision: null },
  'checks-pending': { checks: 'pending', reviewDecision: null },
  'review-required': { reviewDecision: 'review-required' },
  ready: { reviewDecision: 'approved', checks: 'success', mergeable: 'clean' },
  merged: { state: 'merged' },
  closed: { state: 'closed' },
}

/** The badge a list row shows beside a pull request's lifecycle in that stage, without its mark. */
const pullRequestStageWord = (stage: PullRequestStage, view?: PullRequestStateView) => {
  const local = { draftsReady: stage === 'replies-ready', agentWorking: stage === 'agent-working' }
  const { urgent, lifecycle } = pullRequestBadgeSummary(pullRequestBadges(pr(STAGE_FIELDS[stage]), local, view))
  const { label, values, tone, running } = urgent ?? lifecycle
  return { label, ...(values ? { values } : {}), tone, running }
}

describe('pull request stage', () => {
  it('names the most pressing thing first', () => {
    expect(pullRequestStage(pr({ mergeable: 'conflicts', checks: 'failure' }))).toBe('conflicts')
    expect(pullRequestStage(pr({ checks: 'failure', reviewDecision: 'changes-requested' }))).toBe('checks-failing')
    expect(pullRequestStage(pr({ reviewDecision: 'changes-requested', draft: true }))).toBe('changes-requested')
    expect(pullRequestStage(pr({ draft: true, checks: 'pending' }))).toBe('draft')
    expect(pullRequestStage(pr({ checks: 'pending' }))).toBe('checks-pending')
    expect(pullRequestStage(pr())).toBe('review-required')
    expect(pullRequestStage(pr({ reviewDecision: 'approved' }))).toBe('ready')
    expect(pullRequestStage(pr({ reviewDecision: 'approved', openThreads: 2 }))).toBe('review-required')
    expect(pullRequestStage(pr({ reviewDecision: 'approved', mergeable: 'blocked' }))).toBe('review-required')
  })

  it('puts Ramu’s own state ahead of the service’s, but never over a finished pull request', () => {
    expect(pullRequestStage(pr({ checks: 'failure' }), { draftsReady: true })).toBe('replies-ready')
    expect(pullRequestStage(pr(), { agentWorking: true })).toBe('agent-working')
    expect(pullRequestStage(pr({ state: 'merged' }), { draftsReady: true })).toBe('merged')
    expect(pullRequestStage(pr({ state: 'closed' }))).toBe('closed')
  })

  it('uses the hosting services’ shapes', () => {
    expect(pullRequestGlyph(pr({ draft: true }))).toBe('draft')
    expect(pullRequestGlyph(pr({ state: 'merged', draft: true }))).toBe('merged')
    expect(pullRequestGlyph(pr({ state: 'closed' }))).toBe('closed')
    expect(pullRequestGlyph(pr())).toBe('open')
  })
})

describe('pull request lists', () => {
  it('groups yours, review requested and the rest, newest first, leaving empty groups out', () => {
    const rows = [
      pr({ url: 'a', group: 'other', updatedAt: 1 }),
      pr({ url: 'b', group: 'mine', updatedAt: 1 }),
      pr({ url: 'c', group: 'mine', updatedAt: 3 }),
    ]
    expect(groupPullRequests(rows).map(({ group, rows: items }) => [group, items.map((row) => row.url)])).toEqual([
      ['mine', ['c', 'b']],
      ['other', ['a']],
    ])
  })

  it('matches a search on number, title, author and branch', () => {
    expect(matchesPullRequest(pr(), '#4')).toBe(true)
    expect(matchesPullRequest(pr(), 'csv ana')).toBe(true)
    expect(matchesPullRequest(pr(), 'export bo')).toBe(false)
    expect(matchesPullRequest(pr(), '  ')).toBe(true)
  })
})

describe('the Pull requests page', () => {
  const repo = (overrides: Partial<RepositoryPullRequests>): RepositoryPullRequests => ({
    projectId: 'p',
    projectName: 'Bakery',
    repoId: 'r',
    repoName: 'site',
    availability: 'ready',
    viewer: 'ana',
    pullRequests: [],
    local: {},
    ...overrides,
  })
  const rows = pullRequestRows([
    repo({
      pullRequests: [
        pr({ url: 'u/1', number: 1, updatedAt: 1, reviewDecision: 'approved' }),
        pr({ url: 'u/2', number: 2, updatedAt: 5 }),
        pr({ url: 'u/3', number: 3, updatedAt: 3, group: 'review', author: 'bo' }),
      ],
      local: { 'u/2': { draftsReady: true } },
      threads: { 'u/2': [{ taskId: 't', title: 'CSV' }] },
    }),
    repo({
      projectName: 'Shop',
      repoName: 'api',
      pullRequests: [pr({ url: 'u/4', number: 4, updatedAt: 4, state: 'merged' }), pr({ url: 'u/5', group: 'other' })],
    }),
  ])

  it('joins every repository newest first, with Ramu’s own stage and threads', () => {
    expect(rows.map((row) => row.pr.number)).toEqual([2, 4, 3, 1, 4])
    expect(rows[0]).toMatchObject({ stage: 'replies-ready', threads: [{ taskId: 't', title: 'CSV' }] })
  })

  it('puts reviews asked of you and your own pull requests waiting on you under Needs you', () => {
    const numbers = (filter: Parameters<typeof inPullRequestFilter>[1]) =>
      rows.filter((row) => inPullRequestFilter(row, filter)).map((row) => row.pr.number)
    expect(numbers('needs-you')).toEqual([2, 3, 1])
    expect(numbers('review')).toEqual([3])
    expect(numbers('closed')).toEqual([4])
    expect(numbers('open')).toHaveLength(4)
  })

  it('groups reviews asked of you, then yours that wait on you, then the rest as waiting on others', () => {
    const group = (url: string) => pullRequestGroupOf(rows.find((row) => row.pr.url === url)!)
    expect(group('u/3')).toBe('review')
    expect(group('u/2')).toBe('yours')
    expect(group('u/1')).toBe('yours')
    expect(group('u/5')).toBe('waiting')
    expect(group('u/4')).toBeNull()
    expect(rows.filter((row) => pullRequestGroupOf(row) && pullRequestGroupOf(row) !== 'waiting')).toEqual(
      rows.filter((row) => inPullRequestFilter(row, 'needs-you')),
    )
  })

  it('colours a stage word only while the next step is yours, and names a review asked of you', () => {
    expect(pullRequestStageWord('checks-failing')).toEqual({ label: 'Checks failed', tone: 'bad', running: false })
    expect(pullRequestStageWord('checks-failing', { yours: false }).tone).toBe('muted')
    expect(pullRequestStageWord('review-required', { asked: true })).toMatchObject({
      label: 'Review requested',
      tone: 'warn',
    })
    expect(pullRequestStageWord('review-required', { asked: true, reviewed: true })).toMatchObject({
      label: 'You reviewed',
      tone: 'muted',
    })
    expect(pullRequestStageWord('checks-pending')).toMatchObject({ tone: 'warn', running: true })
    expect(pullRequestStageWord('agent-working')).toMatchObject({ tone: 'accent', running: true })
    expect(pullRequestStageWord('merged', { yours: false }).tone).toBe('accent')
  })

  it('finds a row by its project or repository', () => {
    expect(rows.filter((row) => matchesPullRequestRow(row, 'shop api'))).toHaveLength(2)
  })

  it('finds a row by a label, a reviewer asked or the branch it merges into', () => {
    const [row] = pullRequestRows([
      repo({ pullRequests: [pr({ labels: ['needs-design'], requestedReviewers: ['cy'], baseBranch: 'release' })] }),
    ])
    for (const search of ['needs-design', 'cy', 'release']) expect(matchesPullRequestRow(row!, search)).toBe(true)
    expect(matchesPullRequestRow(row!, 'security')).toBe(false)
  })
})

describe('the Pull requests page across hosts', () => {
  const repo = (overrides: Partial<RepositoryPullRequests>): RepositoryPullRequests => ({
    projectId: 'p',
    projectName: 'Bakery',
    repoId: 'r',
    repoName: 'site',
    availability: 'ready',
    viewer: 'ana',
    pullRequests: [pr({ url: 'u/1', number: 1, updatedAt: 2 })],
    local: {},
    ...overrides,
  })

  it('lists a pull request once when several hosts have its repository', () => {
    const rows = mergedPullRequestRows([
      { host: 'laptop', repositories: [repo({})] },
      {
        host: 'vps',
        repositories: [repo({ repoId: 'r2', pullRequests: [pr({ url: 'u/1' }), pr({ url: 'u/2', updatedAt: 9 })] })],
      },
    ])
    expect(rows.map((row) => [row.pr.url, row.host, row.sources.map((source) => source.host)])).toEqual([
      ['u/2', 'vps', ['vps']],
      ['u/1', 'laptop', ['laptop', 'vps']],
    ])
  })

  it('opens it where a thread works on it, else on the host on screen', () => {
    const working = repo({ threads: { 'u/1': [{ taskId: 't', title: 'Fix' }] } })
    expect(
      mergedPullRequestRows(
        [
          { host: 'laptop', repositories: [repo({})] },
          { host: 'vps', repositories: [working] },
        ],
        ['laptop'],
      )[0],
    ).toMatchObject({ host: 'vps', repoId: 'r' })
    expect(
      mergedPullRequestRows(
        [
          { host: 'laptop', repositories: [repo({})] },
          { host: 'vps', repositories: [repo({})] },
        ],
        ['vps'],
      )[0]?.host,
    ).toBe('vps')
  })

  it('prefers a host with a checkout over one that only lists it from the service', () => {
    const rows = mergedPullRequestRows([
      { host: 'laptop', repositories: [repo({ outside: true })] },
      { host: 'vps', repositories: [repo({})] },
    ])
    expect(rows[0]).toMatchObject({ host: 'vps', outside: false })
  })
})

describe('sorting the Pull requests page', () => {
  const row = (stage: ReturnType<typeof pullRequestStage>, updatedAt: number) => ({ pr: pr({ updatedAt }), stage })
  const rows = [row('checks-failing', 9), row('ready', 1), row('draft', 5), row('ready', 3), row('checks-pending', 7)]

  it('puts the ones closest to merging first, newest first within a stage', () => {
    expect(sortPullRequestRows(rows, 'readiness').map((entry) => [entry.stage, entry.pr.updatedAt])).toEqual([
      ['ready', 3],
      ['ready', 1],
      ['checks-pending', 7],
      ['checks-failing', 9],
      ['draft', 5],
    ])
  })

  it('or simply by the most recent change', () => {
    expect(sortPullRequestRows(rows, 'updated').map((entry) => entry.pr.updatedAt)).toEqual([9, 7, 5, 3, 1])
  })
})

describe('hosting services on the Pull requests page', () => {
  const base = {
    projectId: 'p',
    projectName: 'Shop',
    repoId: 'r',
    availability: 'ready' as const,
    viewer: 'me',
    local: {},
  }
  const rows = pullRequestRows([
    { ...base, repoName: 'web', pullRequests: [pr({ url: 'u/1', number: 1 })] },
    { ...base, repoId: 'g', repoName: 'api', service: 'gitlab', pullRequests: [pr({ url: 'u/2', number: 2 })] },
  ])

  it("carries each row's service, GitHub when the list names none", () => {
    expect(rows.map((row) => row.service).sort()).toEqual(['github', 'gitlab'])
  })

  it('writes numbers the way each service does', () => {
    expect(pullRequestRef('github', 4)).toBe('#4')
    expect(pullRequestRef('bitbucket', 4)).toBe('#4')
    expect(pullRequestRef('gitlab', 4)).toBe('!4')
    expect(pullRequestRef('azure', 4)).toBe('!4')
  })

  it('finds rows by their service name', () => {
    expect(rows.filter((row) => matchesPullRequestRow(row, 'gitlab')).map((row) => row.pr.number)).toEqual([2])
  })
})

describe('reading a pull request file diff', () => {
  it('numbers each line on the side it belongs to, from the hunk headers', async () => {
    const { patchRows } = await import('../src/pullRequests')
    const rows = patchRows(
      '@@ -10,3 +10,4 @@ fn\n keep\n-old\n+new\n+added\n\\ No newline at end of file\n@@ -40 +41 @@\n tail',
    )
    expect(rows.map((row) => [row.kind, row.old ?? null, row.new ?? null])).toEqual([
      ['hunk', null, null],
      ['context', 10, 10],
      ['del', 11, null],
      ['add', null, 11],
      ['add', null, 12],
      ['note', null, null],
      ['hunk', null, null],
      ['context', 40, 41],
    ])
    expect(rows[2]!.text).toBe('old')
  })
})

describe('the next step on a pull request', () => {
  it("offers the fix on one's own pull request and the review on someone else's", async () => {
    const { pullRequestNextStep } = await import('../src/pullRequests')
    const step = (overrides: Partial<PullRequestSummary>, mine: boolean) => {
      const value = pr(overrides)
      return pullRequestNextStep(value, pullRequestStage(value), mine)
    }
    expect(step({ reviewDecision: 'approved' }, true)).toBe('merge')
    expect(step({ checks: 'failure' }, true)).toBe('fix-checks')
    expect(step({ checks: 'failure' }, false)).toBe('review')
    expect(step({ mergeable: 'conflicts' }, true)).toBe('resolve-conflicts')
    expect(step({ reviewDecision: 'changes-requested' }, true)).toBe('address-comments')
    expect(step({ draft: true }, true)).toBe('mark-ready')
    expect(step({ checks: 'pending' }, false)).toBe('wait-checks')
    expect(step({ mergeable: 'behind' }, true)).toBe('update-branch')
    expect(step({}, false)).toBe('review')
    expect(step({}, true)).toBe('wait-review')
    expect(step({ state: 'merged' }, true)).toBe('none')
  })
})

describe('repositories in no project', () => {
  it('names a GitHub repository by its owner and name, and refuses anything else', () => {
    expect(outsideRepository(outsideRepoId('friend/site.io'))).toBe('friend/site.io')
    expect(outsideRepository(`outside:${'a'.repeat(39)}/${'b'.repeat(100)}`)).toBe(
      `${'a'.repeat(39)}/${'b'.repeat(100)}`,
    )
    for (const bad of ['repo-1', 'outside:friend', 'outside:friend/site/extra', 'outside:../site', 'outside:friend/..'])
      expect(outsideRepository(bad)).toBeNull()
    expect(outsideRepository(`outside:${'a'.repeat(40)}/site`)).toBeNull()
  })

  it('names a repository on another service by its service, server and path', () => {
    const gitlab = outsideRepoId('team/apps/site', { service: 'gitlab', origin: 'GitLab.Example.com' })
    expect(gitlab).toBe('outside:gitlab@gitlab.example.com/team/apps/site')
    expect(outsidePlace(gitlab)).toEqual({
      service: 'gitlab',
      origin: 'gitlab.example.com',
      repository: 'team/apps/site',
    })
    expect(outsideRepository(gitlab)).toBe('team/apps/site')
    const azure = outsideRepoId('acme/Web Platform/site', { service: 'azure', origin: 'dev.azure.com' })
    expect(outsidePlace(azure)?.repository).toBe('acme/Web Platform/site')
    expect(outsidePlace(outsideRepoId('ws/site', { service: 'bitbucket', origin: 'bitbucket.org' }))).toEqual({
      service: 'bitbucket',
      origin: 'bitbucket.org',
      repository: 'ws/site',
    })
    // A GitHub id is not a place elsewhere, and each service's path has its own number of parts.
    expect(outsidePlace(outsideRepoId('friend/site'))).toBeNull()
    for (const bad of [
      'outside:bitbucket@bitbucket.org/ws/site/extra',
      'outside:azure@dev.azure.com/acme/site',
      'outside:gitlab@gitlab.com/site',
      'outside:gitlab@gitlab.com/team/../site',
      'outside:gitlab@gitlab.com/team/si:te',
      'outside:gitea@gitea.com/team/site',
      'outside:gitlab@-bad/team/site',
    ])
      expect(outsideRepository(bad)).toBeNull()
  })

  it('clones a repository on another service from its own address', () => {
    expect(outsideCloneUrl({ service: 'gitlab', origin: 'gitlab.com', repository: 'team/apps/site' })).toBe(
      'https://gitlab.com/team/apps/site.git',
    )
    expect(outsideCloneUrl({ service: 'bitbucket', origin: 'bitbucket.org', repository: 'ws/site' })).toBe(
      'https://bitbucket.org/ws/site.git',
    )
    expect(outsideCloneUrl({ service: 'azure', origin: 'dev.azure.com', repository: 'acme/Web Platform/site' })).toBe(
      'https://dev.azure.com/acme/Web%20Platform/_git/site',
    )
  })

  it('tells whether a pull request link belongs to the repository on its service', () => {
    const gitlab = { service: 'gitlab' as const, origin: 'gitlab.com', repository: 'team/apps/site' }
    expect(inOutsidePlace(gitlab, 'https://gitlab.com/team/apps/site/-/merge_requests/4')).toBe(true)
    expect(inOutsidePlace(gitlab, 'https://gitlab.com/team/apps/other/-/merge_requests/4')).toBe(false)
    expect(inOutsidePlace(gitlab, 'https://gitlab.example.com/team/apps/site/-/merge_requests/4')).toBe(false)
    expect(inOutsidePlace(gitlab, 'http://gitlab.com/team/apps/site/-/merge_requests/4')).toBe(false)
    const bitbucket = { service: 'bitbucket' as const, origin: 'bitbucket.org', repository: 'ws/site' }
    expect(inOutsidePlace(bitbucket, 'https://bitbucket.org/ws/site/pull-requests/9')).toBe(true)
    const azure = { service: 'azure' as const, origin: 'dev.azure.com', repository: 'acme/Web Platform/site' }
    expect(inOutsidePlace(azure, 'https://dev.azure.com/acme/Web%20Platform/_git/site/pullrequest/12')).toBe(true)
    expect(inOutsidePlace(azure, 'https://dev.azure.com/acme/Web%20Platform/_git/other/pullrequest/12')).toBe(false)
  })
})

describe('shownReviewThreads', () => {
  const thread = (id: string, resolved: boolean, at: number) => ({
    id,
    path: null,
    line: null,
    outdated: false,
    resolved,
    resolvable: true,
    comments: [{ id: `${id}c`, author: null, bot: false, trusted: true, body: '', createdAt: at }],
  })
  const threads = [thread('a', false, 1), thread('b', true, 3), thread('c', false, 2)]

  it('shows unresolved, resolved or every thread, by its latest comment', () => {
    expect(shownReviewThreads(threads, 'open', 'newest').map((entry) => entry.id)).toEqual(['c', 'a'])
    expect(shownReviewThreads(threads, 'resolved', 'newest').map((entry) => entry.id)).toEqual(['b'])
    expect(shownReviewThreads(threads, 'all', 'oldest').map((entry) => entry.id)).toEqual(['a', 'c', 'b'])
  })

  it('leaves the list it was given in its order', () => {
    shownReviewThreads(threads, 'all', 'newest')
    expect(threads.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('searching inside a pull request', () => {
  const thread = {
    id: 't',
    path: 'src/auth/login.ts',
    line: 4,
    outdated: false,
    resolved: false,
    resolvable: true,
    comments: [
      { id: '1', author: 'ana', bot: false, trusted: true, body: 'Rename this token', createdAt: 1 },
      { id: '2', author: 'bo', bot: false, trusted: true, body: 'Done', createdAt: 2 },
    ],
  }

  it('finds a review thread by its file, an author or any comment', () => {
    expect(matchesReviewThread(thread, '')).toBe(true)
    expect(matchesReviewThread(thread, 'login')).toBe(true)
    expect(matchesReviewThread(thread, 'BO token')).toBe(true)
    expect(matchesReviewThread(thread, 'token cy')).toBe(false)
    expect(shownReviewThreads([thread], 'all', 'newest', 'missing')).toEqual([])
  })

  it('finds a changed file by its path, its old path or its diff, and marks the lines that matched', () => {
    const file = {
      path: 'src/new.ts',
      previousPath: 'src/old.ts',
      patch: '@@ -1 +1 @@\n-const a = 1\n+const tokenTtl = 2',
    }
    expect(matchesPullRequestFile(file, 'new.ts')).toBe(true)
    expect(matchesPullRequestFile(file, 'old.ts')).toBe(true)
    expect(matchesPullRequestFile(file, 'TOKENTTL')).toBe(true)
    expect(matchesPullRequestFile({ ...file, patch: null }, 'tokenttl')).toBe(false)
    expect(diffLineMatches('const tokenTtl = 2', 'tokenttl')).toBe(true)
    expect(diffLineMatches('const a = 1', 'tokenttl')).toBe(false)
    expect(diffLineMatches('anything', ' ')).toBe(false)
  })
})

describe('pullRequestRowDetail', () => {
  const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
  it('leads with what an agent prepared, otherwise the stage', () => {
    expect(
      pullRequestRowDetail({ number: 42, stage: 'replies-ready', prepared: { kind: 'replies', count: 3 } }, t),
    ).toBe('#42 · 3 replies drafted')
    expect(
      pullRequestRowDetail({ number: 42, stage: 'replies-ready', prepared: { kind: 'replies', count: 1 } }, t),
    ).toBe('#42 · 1 reply drafted')
    expect(pullRequestRowDetail({ number: 7, stage: 'replies-ready', prepared: { kind: 'review' } }, t)).toBe(
      '#7 · Review drafted',
    )
    expect(pullRequestRowDetail({ number: 7, stage: 'ready' }, t)).toBe('#7 · Ready to merge')
    expect(
      pullRequestRowDetail(
        { number: 7, stage: 'replies-ready', prepared: { kind: 'replies', count: 3 } },
        (key, values) => translate('id', key, values),
      ),
    ).toBe('#7 · 3 balasan sudah didraf')
  })
})

describe('what a pull request waits on people for', () => {
  const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
  const open = {
    state: 'open' as const,
    reviewDecision: 'review-required' as const,
    openThreads: 0,
    requestedReviewers: ['payments-team'],
    approvedBy: ['ana'],
    changesRequestedBy: [],
  }
  const line = (pr: Parameters<typeof pullRequestWaiting>[0], rules?: Parameters<typeof pullRequestWaiting>[1]) => {
    const waiting = pullRequestWaiting(pr, rules)
    return waiting && pullRequestWaitingLine(waiting, t)
  }

  it('counts the approvals still missing when the branch’s rules say how many', () => {
    expect(line(open, { approvals: 2 })).toBe('needs 1 more approval from @payments-team')
    expect(line({ ...open, approvedBy: [] }, { approvals: 2 })).toBe('needs 2 more approvals from @payments-team')
  })

  it('names the code owner as the one missing once the count is met', () => {
    expect(line({ ...open, approvedBy: ['ana', 'bo'] }, { approvals: 2, codeOwners: true })).toBe(
      'needs a code owner’s approval from @payments-team',
    )
  })

  it('says only what the service says when the rules are not readable', () => {
    expect(line(open)).toBe('waiting on review from @payments-team')
    expect(line({ ...open, requestedReviewers: [] })).toBe('no reviewer asked yet')
  })

  it('counts conversations only where the repository requires them resolved', () => {
    const approved = { ...open, reviewDecision: 'approved' as const, openThreads: 2 }
    expect(line(approved, { conversations: true })).toBe('2 conversations to resolve')
    // Open conversations a repository does not require resolved hold nothing up.
    expect(pullRequestWaiting(approved, {})).toBeNull()
    expect(line({ ...open, openThreads: 1 }, { approvals: 2, conversations: true })).toBe(
      'needs 1 more approval from @payments-team · 1 conversation to resolve',
    )
  })

  it('says who requested changes', () => {
    expect(line({ ...open, reviewDecision: 'changes-requested', changesRequestedBy: ['bo'] })).toBe(
      'changes requested by @bo',
    )
  })

  it('waits on nobody once approved, merged or closed', () => {
    expect(pullRequestWaiting({ ...open, reviewDecision: 'approved' }, { approvals: 1 })).toBeNull()
    expect(pullRequestWaiting({ ...open, state: 'merged' })).toBeNull()
  })

  it('gives the reason as a line beside the stage only while the stage is a wait on people', () => {
    const waiting = pullRequestWaiting(open, { approvals: 2 })!
    expect(pullRequestWaitingDetail('review-required', waiting, t)).toBe('needs 1 more approval from @payments-team')
    expect(pullRequestWaitingDetail('checks-failing', waiting, t)).toBeNull()
    expect(pullRequestWaitingDetail('review-required', undefined, t)).toBeNull()
  })

  it('shows the reason on the row in place of the stage’s own words', () => {
    const waiting = pullRequestWaiting(open, { approvals: 2 })!
    expect(pullRequestRowDetail({ number: 42, stage: 'review-required', waiting }, t)).toBe(
      '#42 · needs 1 more approval from @payments-team',
    )
    // A stage that is the person's or the agent's keeps its own words.
    expect(pullRequestRowDetail({ number: 42, stage: 'checks-failing', waiting }, t)).toBe('#42 · Checks failed')
    expect(pullRequestRowDetail({ number: 42, stage: 'review-required' }, t)).toBe('#42 · Waiting on review')
  })
})

describe('pullRequestReviewStage', () => {
  const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
  const tid = (key: string, values?: Record<string, string | number>) => translate('id', key, values)

  it('shows Reviewing while working, drafted, or before any review is sent', () => {
    expect(pullRequestReviewStage({ state: 'open' })).toBe('reviewing')
    expect(pullRequestReviewStage({ state: 'open' }, { agentWorking: true })).toBe('reviewing')
    expect(pullRequestReviewStage({ state: 'open' }, { draftsReady: true })).toBe('reviewing')
    expect(
      pullRequestReviewStage(
        { state: 'open', headCommit: 'aaa', reviewedCommit: 'aaa', reviewedVerdict: 'approve' },
        { hasReviewDraft: true },
      ),
    ).toBe('reviewing')
  })

  it('shows Review sent, Approved, or Changes requested once submitted', () => {
    expect(
      pullRequestReviewStage({ state: 'open', headCommit: 'aaa', reviewedCommit: 'aaa', reviewedVerdict: 'comment' }),
    ).toBe('review-sent')
    expect(
      pullRequestReviewStage({ state: 'open', headCommit: 'aaa', reviewedCommit: 'aaa', reviewedVerdict: 'approve' }),
    ).toBe('approved')
    expect(
      pullRequestReviewStage({
        state: 'open',
        headCommit: 'aaa',
        reviewedCommit: 'aaa',
        reviewedVerdict: 'approve-with-suggestions',
      }),
    ).toBe('approved')
    expect(
      pullRequestReviewStage({
        state: 'open',
        headCommit: 'aaa',
        reviewedCommit: 'aaa',
        reviewedVerdict: 'request-changes',
      }),
    ).toBe('changes-requested')
    expect(pullRequestReviewStage({ state: 'open', viewerReview: { verdict: 'approve', current: true } })).toBe(
      'approved',
    )
  })

  it('shows Updated since your review when the author pushed new commits after the review', () => {
    expect(
      pullRequestReviewStage({ state: 'open', headCommit: 'bbb', reviewedCommit: 'aaa', reviewedVerdict: 'approve' }),
    ).toBe('updated-since-review')
    expect(pullRequestReviewStage({ state: 'open', viewerReview: { verdict: 'comment', current: false } })).toBe(
      'updated-since-review',
    )
    expect(
      pullRequestReviewStage({
        state: 'open',
        viewerReview: { verdict: 'approve', current: true, reviewedAt: 1000, latestCommitAt: 2000 },
      }),
    ).toBe('updated-since-review')
  })

  it('lets a newer forge review supersede an older local record and drops reviewStage when closed or merged', () => {
    expect(
      pullRequestReviewStage({
        state: 'open',
        headCommit: 'bbb',
        reviewedCommit: 'aaa',
        reviewedVerdict: 'comment',
        reviewedAt: 1000,
        viewerReview: { verdict: 'approve', current: true, reviewedAt: 2000 },
      }),
    ).toBe('approved')
    expect(pullRequestReviewStage({ state: 'merged', reviewedVerdict: 'approve' })).toBeUndefined()
    expect(pullRequestReviewStage({ state: 'closed', reviewedVerdict: 'comment' })).toBeUndefined()
  })

  it('formats review stages in English and Indonesian while keeping Waiting on review for author threads', () => {
    const cases = [
      ['reviewing', 'Reviewing', 'Meninjau', 'accent'],
      ['review-sent', 'Review sent', 'Review terkirim', 'muted'],
      ['approved', 'Approved', 'Disetujui', 'ok'],
      ['changes-requested', 'Changes requested', 'Perlu perubahan', 'warn'],
      ['updated-since-review', 'Updated since your review', 'Diperbarui sejak tinjauanmu', 'warn'],
    ] as const
    for (const [reviewStage, en, indonesianLabel, tone] of cases) {
      const taskPr = { number: 119, stage: 'review-required' as const, role: 'reviewer' as const, reviewStage }
      expect(pullRequestStageDetail(taskPr, t)).toBe(en)
      expect(pullRequestStageDetail(taskPr, tid)).toBe(indonesianLabel)
      expect(indonesian[PULL_REQUEST_REVIEW_STAGE_LABEL[reviewStage]]).toBe(indonesianLabel)
      expect(taskPullRequestState(taskPr).tone).toBe(tone)
      expect(PULL_REQUEST_REVIEW_STAGE_TONE[reviewStage]).toBe(tone)
      expect(pullRequestNeedsReviewer(taskPr)).toBe(false)
    }
    const authorPr = {
      number: 42,
      stage: 'review-required' as const,
      role: 'author' as const,
      waiting: { approvals: 1, from: [], codeOwner: false, conversations: 0, changesBy: [], queue: false },
    }
    expect(pullRequestStageDetail({ stage: 'review-required' }, t)).toBe('Waiting on review')
    expect(pullRequestNeedsReviewer(authorPr)).toBe(true)
  })
})

describe('pullRequestMergeOffer', () => {
  const pr = (extra: Partial<PullRequestSummary> = {}) =>
    ({ state: 'open', draft: false, mergeable: 'clean', ...extra }) as PullRequestSummary
  const waiting = { approvals: 1, from: [], codeOwner: false, conversations: 0, changesBy: [], queue: false }

  it('offers Merge when the service says it can merge', () => {
    expect(pullRequestMergeOffer(pr(), true)).toBe('now')
    // A request for changes that the repository does not enforce does not hold the merge.
    expect(pullRequestMergeOffer(pr({ waiting: { ...waiting, approvals: 0, changesBy: ['ana'] } }), false)).toBe('now')
  })

  it('leaves a held pull request to the service’s own automatic merge, or offers nothing without one', () => {
    expect(pullRequestMergeOffer(pr({ mergeable: 'blocked' }), true)).toBe('when-ready')
    expect(pullRequestMergeOffer(pr({ mergeable: 'behind' }), false)).toBe('none')
  })

  it('goes by the missing approval where the service gives no verdict', () => {
    expect(pullRequestMergeOffer(pr({ mergeable: 'unknown' }), false)).toBe('now')
    expect(pullRequestMergeOffer(pr({ mergeable: 'unknown', waiting }), false)).toBe('none')
  })

  it('offers nothing on a draft, a conflict or a pull request no longer open', () => {
    expect(pullRequestMergeOffer(pr({ draft: true }), true)).toBe('none')
    expect(pullRequestMergeOffer(pr({ mergeable: 'conflicts' }), true)).toBe('none')
    expect(pullRequestMergeOffer(pr({ state: 'merged' }), true)).toBe('none')
  })
})

describe('dismissed approvals', () => {
  it('names who approved before and no longer does, until they answer again', () => {
    expect(dismissedApprovals({ approvedBy: ['ana', 'bo'] }, { approvedBy: ['bo'] })).toEqual(['ana'])
    expect(dismissedApprovals({ dismissed: ['ana'] }, { approvedBy: [] })).toEqual(['ana'])
    expect(dismissedApprovals({ dismissed: ['ana'] }, { approvedBy: ['Ana'] })).toEqual([])
    expect(dismissedApprovals({ approvedBy: ['ana'] }, { approvedBy: [], changesRequestedBy: ['ana'] })).toEqual([])
    // A look that does not list approvals says nothing new.
    expect(dismissedApprovals({ approvedBy: ['ana'], dismissed: ['bo'] }, {})).toEqual(['bo'])
  })

  it('says so in the waiting line', () => {
    const waiting = { approvals: 1, from: [], codeOwner: false, conversations: 0, changesBy: [], queue: false }
    const say = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    expect(pullRequestWaitingLine({ ...waiting, dismissed: ['ana'] }, say)).toBe(
      'needs 1 more approval · @ana’s approval no longer stands',
    )
  })
})

describe('pull request list customization', () => {
  const row = (
    number: number,
    extra: Partial<PullRequestSummary> & {
      projectName?: string
      repoName?: string
      stage?: ReturnType<typeof pullRequestStage>
    } = {},
  ) => {
    const summary = pr({
      number,
      url: `https://example.com/pull/${number}`,
      updatedAt: number * 10,
      ...extra,
    })
    return {
      pr: summary,
      stage: extra.stage ?? pullRequestStage(summary),
      projectName: extra.projectName ?? 'ramu',
      repoName: extra.repoName ?? 'ramu',
      service: 'github' as const,
    }
  }

  it('sorts oldest updated first as well as newest and closest to merging', () => {
    const rows = [row(2, { updatedAt: 20 }), row(1, { updatedAt: 10 }), row(3, { updatedAt: 30 })]
    expect(sortPullRequestRows(rows, 'oldest').map((entry) => entry.pr.number)).toEqual([1, 2, 3])
    expect(sortPullRequestRows(rows, 'updated').map((entry) => entry.pr.number)).toEqual([3, 2, 1])
  })

  it('groups by what it needs, by repository alphabetically, or ungrouped', () => {
    const rows = [
      row(1, { group: 'mine', checks: 'failure', projectName: 'zeta', repoName: 'zeta' }),
      row(2, { group: 'review', projectName: 'alpha', repoName: 'api' }),
      row(3, { group: 'mine', projectName: 'alpha', repoName: 'api' }),
    ]
    expect(
      groupPullRequestRows(rows, 'needs').map((group) => [group.kind, group.rows.map((r) => r.pr.number)]),
    ).toEqual([
      ['review', [2]],
      ['yours', [1]],
      ['waiting', [3]],
    ])
    expect(
      groupPullRequestRows(rows, 'repo').map((group) => [group.label, group.rows.map((r) => r.pr.number)]),
    ).toEqual([
      ['alpha / api', [2, 3]],
      ['zeta', [1]],
    ])
    expect(groupPullRequestRows(rows, 'none').map((group) => [group.kind, group.rows.map((r) => r.pr.number)])).toEqual(
      [['all', [1, 2, 3]]],
    )
    // Closed lists stay flat under "needs", but still honor grouping by repository.
    const closedRows = [
      row(4, { state: 'merged', projectName: 'b', repoName: 'b' }),
      row(5, { state: 'closed', projectName: 'a', repoName: 'a' }),
    ]
    expect(groupPullRequestRows(closedRows, 'needs', true).map((group) => group.kind)).toEqual(['all'])
    expect(groupPullRequestRows(closedRows, 'repo', true).map((group) => group.label)).toEqual(['a', 'b'])
    expect(groupPullRequestRows([], 'needs')).toEqual([])
  })

  it('parses saved preferences safely, migrates fallbacks, and detects customization', () => {
    expect(parsePullRequestListPrefs(null)).toEqual(DEFAULT_PULL_REQUEST_LIST_PREFS)
    expect(parsePullRequestListPrefs('{bad', { sort: 'readiness' })).toEqual({
      ...DEFAULT_PULL_REQUEST_LIST_PREFS,
      sort: 'readiness',
    })
    const parsed = parsePullRequestListPrefs(
      JSON.stringify({ sort: 'oldest', grouping: 'repo', hideDrafts: true, showAuthor: false, showDiffSize: 'nope' }),
    )
    expect(parsed).toEqual({
      sort: 'oldest',
      grouping: 'repo',
      hideDrafts: true,
      showAuthor: false,
      showDiffSize: true,
    })
    expect(isCustomizedPullRequestListPrefs(DEFAULT_PULL_REQUEST_LIST_PREFS)).toBe(false)
    expect(isCustomizedPullRequestListPrefs(parsed)).toBe(true)
    expect(pullRequestRepoDisplay({ projectName: 'ramu', repoName: 'ramu' })).toBe('ramu')
    expect(pullRequestRepoDisplay({ projectName: 'web', repoName: 'web-app' })).toBe('web / web-app')
  })
})

describe('reviewed pull request follow-up activity', () => {
  const reviewed = (viewerReview: PullRequestSummary['viewerReview'], extra: Partial<PullRequestSummary> = {}) => {
    const item = pr({
      number: 94,
      group: 'review',
      author: 'bo',
      updatedAt: 1_000,
      viewerReview,
      ...extra,
    })
    return { pr: item, stage: pullRequestStage(item) }
  }

  it('moves a reviewed PR with no post-review activity to Waiting on others and excludes it from Needs you', () => {
    for (const extra of [
      {},
      { reviewDecision: 'changes-requested' as const },
      { reviewDecision: 'approved' as const },
      { checks: 'failure' as const },
    ]) {
      const row = reviewed(
        {
          verdict: 'approve',
          current: true,
          reviewedAt: 2_000,
          latestCommitAt: 1_500,
          latestReplyAt: 1_800,
          reRequestedAt: 1_000,
        },
        extra,
      )
      expect(pullRequestReviewFollowUp(row.pr)).toEqual({ kind: 'waiting' })
      expect(pullRequestNeedsYou(row)).toBe(false)
      expect(pullRequestGroupOf(row)).toBe('waiting')
      expect(inPullRequestFilter(row, 'needs-you')).toBe(false)
      // Its review side says it waits on its author, quietly; failing checks, when it has them, read first.
      const review = pullRequestBadges(
        row.pr,
        {},
        {
          asked: true,
          yours: false,
          followUp: pullRequestReviewFollowUp(row.pr),
        },
      ).find((badge) => badge.dimension === 'review')
      expect(review).toMatchObject({ label: 'Waiting on author', tone: 'muted', running: false })
    }
    // Drafted replies/review ready to send still keep the PR in Needs your review.
    const drafted = {
      pr: reviewed({ verdict: 'comment', current: true, reviewedAt: 2_000 }).pr,
      stage: 'replies-ready' as const,
    }
    expect(pullRequestNeedsYou(drafted)).toBe(true)
    expect(pullRequestGroupOf(drafted)).toBe('review')
    expect(
      pullRequestStageWord(drafted.stage, {
        asked: true,
        yours: true,
        followUp: pullRequestReviewFollowUp(drafted.pr),
      }),
    ).toEqual({ label: 'Replies ready', tone: 'warn', running: false })
  })

  it('returns to Needs your review on new commits, replies or re-request with the right label and activity time', () => {
    const commits = reviewed({ verdict: 'request-changes', current: false, reviewedAt: 2_000, latestCommitAt: 3_500 })
    expect(pullRequestNeedsYou(commits)).toBe(true)
    expect(pullRequestGroupOf(commits)).toBe('review')
    expect(pullRequestRowTime(commits.pr)).toBe(3_500)
    expect(
      pullRequestStageWord(commits.stage, {
        asked: true,
        yours: true,
        followUp: pullRequestReviewFollowUp(commits.pr),
      }),
    ).toEqual({ label: 'New commits since your review', tone: 'warn', running: false })

    const oneReply = reviewed({
      verdict: 'comment',
      current: true,
      reviewedAt: 2_000,
      latestReplyAt: 4_000,
      replyCount: 1,
    })
    expect(pullRequestNeedsYou(oneReply)).toBe(true)
    expect(pullRequestGroupOf(oneReply)).toBe('review')
    expect(pullRequestRowTime(oneReply.pr)).toBe(4_000)
    expect(
      pullRequestStageWord(oneReply.stage, {
        asked: true,
        yours: true,
        followUp: pullRequestReviewFollowUp(oneReply.pr),
      }),
    ).toEqual({ label: '1 new reply', tone: 'warn', running: false })

    const manyReplies = reviewed({
      verdict: 'comment',
      current: true,
      reviewedAt: 2_000,
      latestReplyAt: 4_500,
      replyCount: 3,
    })
    expect(
      pullRequestStageWord(manyReplies.stage, {
        asked: true,
        yours: true,
        followUp: pullRequestReviewFollowUp(manyReplies.pr),
      }),
    ).toEqual({ label: '{0} new replies', values: { 0: 3 }, tone: 'warn', running: false })

    const reRequested = reviewed({ verdict: 'approve', current: true, reviewedAt: 2_000, reRequestedAt: 5_000 })
    expect(pullRequestNeedsYou(reRequested)).toBe(true)
    expect(pullRequestGroupOf(reRequested)).toBe('review')
    expect(pullRequestRowTime(reRequested.pr)).toBe(5_000)
    expect(
      pullRequestStageWord(reRequested.stage, {
        asked: true,
        yours: true,
        followUp: pullRequestReviewFollowUp(reRequested.pr),
      }),
    ).toEqual({ label: 'Re-review requested', tone: 'warn', running: false })
  })

  it('orders follow-up precedence as re-request > new commits > replies', () => {
    const all = reviewed({
      verdict: 'request-changes',
      current: false,
      reviewedAt: 1_000,
      latestReplyAt: 2_000,
      replyCount: 2,
      latestCommitAt: 3_000,
      reRequestedAt: 4_000,
    })
    expect(pullRequestReviewFollowUp(all.pr)).toEqual({ kind: 're-requested', at: 4_000 })
    expect(pullRequestRowTime(all.pr)).toBe(4_000)

    const commitsAndReplies = reviewed({
      verdict: 'request-changes',
      current: false,
      reviewedAt: 1_000,
      latestReplyAt: 5_000,
      replyCount: 2,
      latestCommitAt: 3_000,
    })
    expect(pullRequestReviewFollowUp(commitsAndReplies.pr)).toEqual({ kind: 'commits', at: 3_000 })
    expect(pullRequestRowTime(commitsAndReplies.pr)).toBe(3_000)
  })

  it('falls back to today’s behaviour when post-review activity is unknown', () => {
    const unknown = reviewed({ verdict: 'approve', current: true })
    expect(pullRequestReviewFollowUp(unknown.pr)).toEqual({ kind: 'unknown' })
    expect(pullRequestNeedsYou(unknown)).toBe(true)
    expect(pullRequestGroupOf(unknown)).toBe('review')
    expect(pullRequestRowTime(unknown.pr)).toBe(1_000)
    expect(
      pullRequestStageWord('review-required', {
        asked: true,
        reviewed: true,
        yours: true,
        followUp: pullRequestReviewFollowUp(unknown.pr),
      }),
    ).toEqual({ label: 'You reviewed', tone: 'muted', running: false })
  })

  it('sorts by post-review activity time and translates all new labels to Indonesian', () => {
    const newerActivity = reviewed({
      verdict: 'comment',
      current: true,
      reviewedAt: 1_000,
      latestReplyAt: 9_000,
      replyCount: 2,
    })
    const olderPr = { pr: pr({ number: 10, updatedAt: 5_000 }), stage: 'review-required' as const }
    expect(sortPullRequestRows([olderPr, newerActivity], 'updated').map((row) => row.pr.number)).toEqual([94, 10])
    expect(translate('id', 'Waiting on author')).toBe('Menunggu penulis')
    expect(translate('id', 'New commits since your review')).toBe('Commit baru sejak tinjauanmu')
    expect(translate('id', '1 new reply')).toBe('1 balasan baru')
    expect(translate('id', '{0} new replies', { 0: 3 })).toBe('3 balasan baru')
    expect(translate('id', 'Re-review requested')).toBe('Tinjauan ulang diminta')
  })
})

describe('headMoved', () => {
  it('says the pull request moved only when both heads are known and differ', () => {
    expect(headMoved('a1', 'b2')).toBe(true)
    expect(headMoved('a1', 'a1')).toBe(false)
    expect(headMoved(undefined, 'b2')).toBe(false)
    expect(headMoved('a1', undefined)).toBe(false)
  })
})

describe('viewed ticks on the service', () => {
  it('uses the service’s ticks only when it gave one for every file', () => {
    expect(viewedOnService([{ viewed: true }, { viewed: false }])).toBe(true)
    expect(viewedOnService([{ viewed: true }, {}])).toBe(false)
    expect(viewedOnService([])).toBe(false)
  })

  it('shows the person’s latest choice over what the service last said', () => {
    const choices = new Map([['a.ts', false]])
    expect(viewedNow({ path: 'a.ts', viewed: true }, choices)).toBe(false)
    expect(viewedNow({ path: 'b.ts', viewed: true }, choices)).toBe(true)
    expect(viewedNow({ path: 'c.ts' }, choices)).toBe(false)
  })
})
