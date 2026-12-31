import { afterEach, describe, expect, it, vi } from 'vitest'
import { MERGE_WAIT, REVIEW_REFUSED } from '@ramu/shared/mergeWait'
import type { ForgeCheck, MergeOptions, PullRequestInfo } from '@ramu/shared/types'
import { tmpdir } from 'node:os'
import { MergeWaits } from '../src/background/mergeWaits'
import * as forge from '../src/workspace/forge'
import { azureMergeOptions, branchToken } from '../src/workspace/forge/azure'
import { bitbucketMergeOptions, type RawMergeabilityCheck } from '../src/workspace/forge/bitbucket'
import { missingReviewOf, optionalReviewOf, type RawBlockedBy } from '../src/workspace/forge/githubPulls'
import { gitlabMergeOptions } from '../src/workspace/forge/gitlab'

vi.mock('../src/workspace/forge', () => ({
  pullRequestAction: vi.fn(),
  pullRequestStatus: vi.fn(),
  repositoryAccount: vi.fn(),
  mergeOptions: vi.fn(),
  serviceOf: vi.fn(),
  noVerdictChecks: vi.fn(async () => []),
  cancelAutoMerge: vi.fn(),
}))
afterEach(() => vi.clearAllMocks())

const passed = [{ name: 'CI', state: 'success' as const, url: null }]
const running = [{ name: 'CI', state: 'pending' as const, url: null }]

describe('Bitbucket', () => {
  const reviewer = (nickname: string, state: { approved?: boolean; state?: string } = {}) => ({
    role: 'REVIEWER',
    approved: false,
    ...state,
    user: { uuid: nickname, nickname },
  })
  const pr = {
    id: 3,
    title: 'Add search',
    state: 'OPEN' as const,
    source: { branch: { name: 's' }, commit: { hash: 'abc1234' } },
    destination: { branch: { name: 'main' } },
    links: { html: { href: 'u' } },
    participants: [reviewer('noah')],
  }
  const read = (
    merge: RawMergeabilityCheck[] | null,
    over: Partial<typeof pr & { draft: boolean }> = {},
    checks: ForgeCheck[] = passed,
  ) => bitbucketMergeOptions({ ...pr, ...over }, { checks, conflicts: false, permission: 'write', merge }).missingReview
  const rule = (kind: string, blocking = true) => ({ type: 'standard_merge_check', blocking, check: { kind } })

  it('merges past a reviewer who has not answered, without claiming a rule', () => {
    const missing = { from: ['noah'], base: 'main', head: 'abc1234' }
    expect(read(null)).toEqual(missing)
    // Its merge checks were read and want no approval.
    expect(read([rule('minimum_approvals', false)])).toEqual({ ...missing, optional: true })
  })

  it('names the rule and offers nothing where Bitbucket enforces it, also when one of two approved', () => {
    const participants = [reviewer('ana', { approved: true }), reviewer('noah')]
    expect(read([rule('minimum_approvals')], { participants })).toEqual({
      from: ['noah'],
      required: true,
      refused: REVIEW_REFUSED.bitbucket,
      base: 'main',
      head: 'abc1234',
    })
  })

  it('is not the review alone with changes requested, checks unfinished, a draft or another rule in the way', () => {
    expect(read(null, { participants: [reviewer('noah', { state: 'changes_requested' })] })).toBeUndefined()
    expect(read(null, {}, running)).toBeUndefined()
    expect(read(null, {}, [{ name: 'CI', state: 'skipped', url: null, cancelled: true }])).toBeUndefined()
    expect(read(null, { draft: true })).toBeUndefined()
    expect(read([rule('resolved_tasks')])).toBeUndefined()
    expect(read(null, { participants: [reviewer('noah', { approved: true })] })).toBeUndefined()
  })
})

describe('GitHub', () => {
  const pr = {
    number: 7,
    title: 'Fix',
    url: 'u',
    state: 'OPEN',
    isDraft: false,
    baseRefName: 'main',
    headRefName: 'fix',
    headRefOid: 'abc1234',
    updatedAt: '',
    isCrossRepository: false,
    reviewDecision: 'REVIEW_REQUIRED',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    author: { login: 'me' },
    reviewRequests: { nodes: [{ requestedReviewer: { login: 'noah' } }, { requestedReviewer: { slug: 'web' } }] },
    reviewThreads: { nodes: [{ isResolved: false }] },
  }
  const admin: RawBlockedBy = {
    viewerCanMergeAsAdmin: true,
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ name: 'CI' }] } } } }] },
  }
  const facts = { queue: false, behind: false }
  const rules = [{ type: 'pull_request', parameters: { required_approving_review_count: 1 } }]
  type Rules = Parameters<typeof missingReviewOf>[2]

  it('merges past the review only for an account GitHub says may bypass the rules', () => {
    expect(missingReviewOf(pr, admin, rules, facts)?.missing).toEqual({
      from: ['noah', 'web'],
      required: true,
      base: 'main',
      head: 'abc1234',
    })
    const refused = (blocked: RawBlockedBy | null, given: Rules = rules, queue = false) =>
      missingReviewOf(pr, blocked, given, { ...facts, queue })?.missing.refused
    expect(refused({ ...admin, viewerCanMergeAsAdmin: false })).toBe(REVIEW_REFUSED.permission)
    expect(refused(null)).toBe(REVIEW_REFUSED.unknown)
    expect(refused(admin, rules, true)).toBe(REVIEW_REFUSED.queue)
    expect(refused(admin, null)).toBe(REVIEW_REFUSED.otherRules)
    expect(refused(admin, [...rules, { type: 'required_signatures' }])).toBe(REVIEW_REFUSED.otherRules)
  })

  it('never lets the bypass cover a missing check, an open conversation, a branch behind or requested changes', () => {
    const needs = (context: string) => [
      ...rules,
      { type: 'required_status_checks', parameters: { required_status_checks: [{ context }] } },
    ]
    expect(missingReviewOf(pr, admin, needs('CI'), facts)).not.toBeNull()
    expect(missingReviewOf(pr, admin, needs('Deploy'), facts)).toBeNull()
    const resolve = [{ type: 'pull_request', parameters: { required_review_thread_resolution: true } }]
    expect(missingReviewOf(pr, admin, resolve, facts)).toBeNull()
    expect(missingReviewOf(pr, admin, rules, { ...facts, behind: true })).toBeNull()
    expect(missingReviewOf({ ...pr, reviewDecision: 'CHANGES_REQUESTED' }, admin, rules, facts)).toBeNull()
    const failing = { commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }
    expect(missingReviewOf({ ...pr, ...failing } as typeof pr, admin, rules, facts)).toBeNull()
  })

  it('keeps to the merge methods the rules allow, which a bypass would skip too', () => {
    const found = missingReviewOf(pr, admin, [...rules, { type: 'required_linear_history' }], facts)!
    expect((['merge', 'squash', 'rebase'] as const).filter(found.allows)).toEqual(['squash', 'rebase'])
    const only = [{ type: 'pull_request', parameters: { allowed_merge_methods: ['merge'] } }]
    expect(missingReviewOf(pr, admin, only, facts)!.allows('squash')).toBe(false)
  })

  it('merges at once past a reviewer no rule requires, and only while nobody has answered', () => {
    const open = { ...pr, reviewDecision: null, mergeStateStatus: 'CLEAN' }
    const none = { blockers: [] }
    const read = (over: object = {}, queue = false, options = none as { blockers: string[] }) =>
      optionalReviewOf({ ...open, ...over } as unknown as typeof pr, options, queue)
    const from = ['noah', 'web']
    expect(read()).toEqual({ asked: from, missingReview: { from, optional: true, base: 'main', head: 'abc1234' } })
    // Still waited for, but not all that is missing.
    const rollup = (state: string) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } })
    expect(read(rollup('PENDING'))).toEqual({ asked: from })
    expect(read(rollup('FAILURE'))).toEqual({ asked: from })
    expect(read({}, false, { blockers: ['This account cannot merge into this repository.'] })).toEqual({ asked: from })
    expect(read({}, true)).toEqual({ asked: from })
    const gave = (state: string) => ({
      latestOpinionatedReviews: { nodes: [{ state, submittedAt: '', author: null }] },
    })
    expect(read(gave('APPROVED'))).toEqual({})
    expect(read(gave('CHANGES_REQUESTED'))).toEqual({})
    expect(read({ reviewRequests: { nodes: [] } })).toEqual({})
  })
})

it('GitLab merges past a reviewer who has not answered where the project requires no approval', () => {
  const mr = {
    iid: 4,
    title: 'Add search',
    web_url: 'u',
    state: 'opened' as const,
    target_branch: 'main',
    source_branch: 's',
    sha: 'abc1234',
    detailed_merge_status: 'mergeable',
    head_pipeline: { status: 'success' },
  }
  const reviewer = (username: string, state: string) => ({ user: { username }, state })
  const noah = reviewer('noah', 'unreviewed')
  const read = (
    over: object = {},
    reviewers = [noah],
    approvals: object | null = { approved: true, approved_by: [] },
  ) => {
    const { asked, missingReview } = gitlabMergeOptions({}, { ...mr, ...over } as never, approvals, reviewers)
    return { asked, missingReview }
  }
  const nothing = { asked: undefined, missingReview: undefined }
  expect(read({}, [noah, reviewer('ana', 'reviewed')])).toEqual({
    asked: ['noah'],
    missingReview: { from: ['noah'], optional: true, base: 'main', head: 'abc1234' },
  })
  const waits = { asked: ['noah'], missingReview: undefined }
  expect(read({ head_pipeline: { status: 'running' } })).toEqual(waits)
  expect(read({ detailed_merge_status: 'discussions_not_resolved' })).toEqual(waits)
  expect(read({ user: { can_merge: false } })).toEqual(waits)
  expect(read({}, [noah, reviewer('ana', 'requested_changes')])).toEqual(nothing)
  expect(read({}, [noah], { approved: true, approved_by: [{ user: { username: 'ana' } }] })).toEqual(nothing)
  expect(read({}, [noah], { approved: false, approved_by: [] })).toEqual(nothing)
  expect(read({}, [noah], null)).toEqual(nothing)
})

it('GitLab requires the approval and has no way past it', () => {
  const mr = {
    iid: 4,
    title: 'Add search',
    web_url: 'u',
    state: 'opened' as const,
    target_branch: 'main',
    source_branch: 's',
    sha: 'abc1234',
    detailed_merge_status: 'not_approved',
    head_pipeline: { status: 'success' },
    reviewers: [{ username: 'ana' }, { username: 'noah' }],
  }
  const approvals = { approved_by: [{ user: { username: 'Ana' } }] }
  expect(gitlabMergeOptions({}, mr as never, approvals).missingReview).toEqual({
    from: ['noah'],
    required: true,
    refused: REVIEW_REFUSED.gitlab,
    base: 'main',
    head: 'abc1234',
  })
  const still = { ...mr, head_pipeline: { status: 'running' } }
  expect(gitlabMergeOptions({}, still as never).missingReview).toBeUndefined()
  const changes = { ...mr, detailed_merge_status: 'requested_changes' }
  expect(gitlabMergeOptions({}, changes as never).missingReview).toBeUndefined()
})

describe('Azure DevOps', () => {
  const pr = {
    pullRequestId: 5,
    title: 'Add search',
    status: 'active' as const,
    sourceRefName: 'refs/heads/s',
    targetRefName: 'refs/heads/main',
    lastMergeSourceCommit: { commitId: 'abc1234' },
    mergeStatus: 'succeeded' as const,
    reviewers: [
      { vote: 10, displayName: 'Ana' },
      { vote: 0, isRequired: true, displayName: 'Noah' },
    ],
  }
  const policy = (id: string) => ({
    status: 'queued' as const,
    configuration: { type: { id }, isBlocking: true },
  })
  const reviewers = policy('fd2167ab-b0be-447a-8ec8-39368250530e')
  const read = (mayBypass: boolean | null, policies = [reviewers], checks: ForgeCheck[] = passed, over = {}) =>
    azureMergeOptions({ ...pr, ...over } as never, checks, policies, mayBypass).missingReview

  it('completes past the reviewers only for an account that may bypass policies', () => {
    expect(read(true)).toEqual({ from: ['Noah'], required: true, base: 'main', head: 'abc1234' })
    expect(read(false)?.refused).toBe(REVIEW_REFUSED.permission)
    expect(read(null)?.refused).toBe(REVIEW_REFUSED.unknown)
  })

  it('never lets the bypass cover another policy, a build or a vote against it', () => {
    expect(read(true, [reviewers, policy('c6a1889d-b943-4856-b76f-9e46bb6b0df2')])).toBeUndefined()
    expect(read(true, [reviewers, policy('0609b952-1397-4640-95ec-e00a01b2c241')])).toBeUndefined()
    expect(read(true, [reviewers], running)).toBeUndefined()
    expect(read(true, [reviewers], passed, { reviewers: [{ vote: -10, displayName: 'Noah' }] })).toBeUndefined()
  })

  it('asks about the target branch as Azure DevOps spells it', () => {
    expect(branchToken('p', 'r', 'refs/heads/a/master')).toBe('repoV2/p/r/refs/heads/6100/6d0061007300740065007200')
  })
})

describe('a merge that only lacks a review', () => {
  const url = 'https://bitbucket.org/acme/app/pull-requests/3'
  const place = { taskId: 't', repoId: 'r', cwd: tmpdir() }
  const later = { kind: 'auto-merge', method: 'squash', deleteBranch: true } as const
  const now = { kind: 'merge', method: 'squash', deleteBranch: true, head: 'aaa1111', withoutReview: true } as const
  let pr: PullRequestInfo
  let options: MergeOptions
  const merges = () =>
    vi
      .mocked(forge.pullRequestAction)
      .mock.calls.map((call) => call[2])
      .filter((action) => action.kind === 'merge')

  async function waiting() {
    pr = {
      number: 3,
      title: 'Add search',
      url,
      state: 'open',
      draft: false,
      baseBranch: 'main',
      headBranch: 's',
      headCommit: 'aaa1111',
      author: 'me',
      reviewDecision: 'review-required',
      checks: passed,
    }
    options = {
      methods: ['squash'],
      blockers: [],
      canDeleteBranch: true,
      missingReview: { from: ['noah'], base: 'main', head: 'aaa1111' },
    }
    vi.mocked(forge.serviceOf).mockResolvedValue('bitbucket')
    vi.mocked(forge.repositoryAccount).mockResolvedValue({ login: 'me' } as never)
    vi.mocked(forge.pullRequestStatus).mockImplementation(async () => ({ availability: 'ready', pullRequest: pr }))
    vi.mocked(forge.mergeOptions).mockImplementation(async () => options)
    vi.mocked(forge.pullRequestAction).mockImplementation(async (_cwd, _url, action) => {
      if (action.kind === 'auto-merge') throw new Error('Bitbucket has none')
    })
    let kept: unknown
    const waits = new MergeWaits(
      {
        getAppState: <T>(_key: string, fallback: T) => (kept as T) ?? fallback,
        setAppState: (_key: string, value: unknown) => void (kept = value),
        getRepository: () => ({ root: tmpdir() }) as never,
      },
      () => {},
      async () => {},
    )
    const held = await waits.act(place, url, later)
    return { waits, held }
  }

  it('says whom it waits for, and merges the commit the person saw once they say so', async () => {
    const { waits, held } = await waiting()
    expect(held).toMatchObject({
      state: 'waiting',
      note: { text: MERGE_WAIT.reviewFrom, values: { '0': 'noah' } },
      missingReview: { from: ['noah'], head: 'aaa1111' },
    })
    const updated = vi.fn<MergeWaits['updated']>()
    waits.updated = updated
    expect(await waits.act(place, url, now)).toBeNull()
    expect(merges()).toEqual([now])
    expect(waits.current(url)).toBeNull()
    expect(updated).toHaveBeenLastCalledWith(
      expect.objectContaining({ state: 'merged', note: { text: MERGE_WAIT.mergedNow } }),
    )
    expect(updated.mock.lastCall![0]).not.toHaveProperty('missingReview')
  })

  it('merges nothing and goes on waiting for new commits, unfinished checks, a rule or requested changes', async () => {
    const { waits } = await waiting()
    const refused = (text: string) => expect(waits.act(place, url, now)).rejects.toThrow(text)
    const before = { pr, options }
    pr = { ...pr, headCommit: 'bbb2222' }
    await refused(MERGE_WAIT.moved)
    pr = { ...before.pr, checks: running }
    await refused(MERGE_WAIT.notOnlyReview)
    pr = { ...before.pr, reviewDecision: 'changes-requested' }
    options = { ...options, missingReview: undefined }
    await refused(MERGE_WAIT.notOnlyReview)
    pr = before.pr
    options = {
      ...options,
      missingReview: { ...before.options.missingReview!, required: true, refused: REVIEW_REFUSED.bitbucket },
    }
    await refused(REVIEW_REFUSED.bitbucket)
    expect(merges()).toEqual([])
    expect(waits.current(url)?.state).toBe('waiting')
  })

  it('shows the service’s own reason when it refuses', async () => {
    const { waits } = await waiting()
    vi.mocked(forge.pullRequestAction).mockRejectedValue(new Error('2 approvals are needed on main'))
    await expect(waits.act(place, url, now)).rejects.toThrow('2 approvals are needed on main')
    expect(waits.current(url)?.state).toBe('waiting')
  })

  it('holds requested changes without offering a way past them', async () => {
    const { waits } = await waiting()
    pr = { ...pr, reviewDecision: 'changes-requested' }
    await waits.recheck(url)
    expect(waits.current(url)).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.changes } })
    expect(waits.current(url)).not.toHaveProperty('missingReview')
  })

  it('refuses an agent’s merge that would skip the review without saying so', async () => {
    const { waits } = await waiting()
    const plain = { kind: 'merge', method: 'squash', deleteBranch: true } as const
    await expect(waits.act(place, url, plain, { agent: true })).rejects.toThrow(
      /review from noah.*only when the person/s,
    )
    options = { ...options, missingReview: undefined }
    await expect(waits.act(place, url, plain, { agent: true })).rejects.toThrow('Nothing was merged')
    expect(merges()).toEqual([])
    pr = { ...pr, reviewDecision: 'approved' }
    await waits.act(place, url, plain, { agent: true })
    expect(merges()).toEqual([plain])
  })

  describe.each(['github', 'gitlab', 'azure'] as const)('on %s, where nothing requires it', (service) => {
    async function optional() {
      const { waits } = await waiting()
      await waits.stop(url)
      vi.mocked(forge.serviceOf).mockResolvedValue(service)
      vi.mocked(forge.pullRequestAction).mockClear().mockResolvedValue(undefined)
      pr = { ...pr, reviewDecision: service === 'azure' ? 'review-required' : null }
      options = { ...options, asked: ['noah'] }
      return waits
    }

    it('waits for the reviewer when asked to, and merges without them on the person’s word', async () => {
      const waits = await optional()
      expect(await waits.act(place, url, later)).toMatchObject({
        state: 'waiting',
        note: { text: MERGE_WAIT.reviewFrom, values: { '0': 'noah' } },
        missingReview: { from: ['noah'] },
      })
      expect(forge.pullRequestAction).not.toHaveBeenCalled()
      await waits.act(place, url, now)
      expect(merges()).toEqual([now])
    })

    it('leaves a merge the person asked for before the checks passed to the service', async () => {
      const waits = await optional()
      pr = { ...pr, checks: running, autoMerge: true }
      options = { ...options, missingReview: undefined }
      expect(await waits.act(place, url, later)).toMatchObject({ by: 'service' })
      expect(forge.pullRequestAction).toHaveBeenCalledWith(place.cwd, url, later)
      pr = { ...pr, checks: passed }
      options = { ...options, missingReview: { from: ['noah'], base: 'main', head: 'aaa1111' } }
      await waits.recheck(url)
      expect(waits.current(url)).toMatchObject({ note: { text: MERGE_WAIT.service } })
    })

    it('never lets an agent’s merge pass the reviewer by itself, now or once the checks pass', async () => {
      const waits = await optional()
      pr = { ...pr, checks: running }
      options = { ...options, missingReview: undefined }
      const plain = { kind: 'merge', method: 'squash', deleteBranch: true } as const
      await expect(waits.act(place, url, plain, { agent: true })).rejects.toThrow('review from noah')
      const held = await waits.act(place, url, later, { agent: true })
      expect(held).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.checks } })
      expect(held).not.toHaveProperty('by')
      pr = { ...pr, checks: passed }
      await waits.recheck(url)
      expect(waits.current(url)).toMatchObject({ note: { text: MERGE_WAIT.reviewFrom } })
      expect(forge.pullRequestAction).not.toHaveBeenCalled()
      options = { ...options, asked: undefined }
      await waits.recheck(url)
      expect(merges()).toHaveLength(1)
    })
  })

  it.each([
    ['github', 'At least 1 approving review is required by reviewers with write access.'],
    ['gitlab', '405 Method Not Allowed: approval is required'],
    ['azure', 'TF401027: You need the bypass permission'],
  ] as const)('keeps the merge %s holds itself when it refuses, and shows its reason', async (service, reason) => {
    const { waits } = await waiting()
    await waits.stop(url)
    vi.mocked(forge.serviceOf).mockResolvedValue(service)
    vi.mocked(forge.pullRequestAction).mockResolvedValue(undefined)
    pr = { ...pr, autoMerge: true, mergeable: 'blocked' }
    options = { ...options, missingReview: { from: ['noah'], required: true, base: 'main', head: 'aaa1111' } }
    expect(await waits.act(place, url, later)).toMatchObject({ by: 'service', missingReview: { required: true } })
    vi.mocked(forge.pullRequestAction).mockRejectedValue(new Error(reason))
    await expect(waits.act(place, url, now)).rejects.toThrow(reason)
    expect(forge.cancelAutoMerge).not.toHaveBeenCalled()
    expect(waits.current(url)).toMatchObject({ state: 'waiting', by: 'service' })
  })
})
