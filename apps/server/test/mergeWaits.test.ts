import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MERGE_WAIT, plainMergeRefusal } from '@ramu/shared/mergeWait'
import type { ForgeCheck, MergeOptions, PullRequestInfo } from '@ramu/shared/types'
import { MergeWaits } from '../src/background/mergeWaits'
import * as forge from '../src/workspace/forge'

vi.mock('../src/workspace/forge', () => ({
  pullRequestAction: vi.fn(),
  pullRequestStatus: vi.fn(),
  repositoryAccount: vi.fn(),
  mergeOptions: vi.fn(),
  serviceOf: vi.fn(),
  noVerdictChecks: vi.fn(),
  cancelAutoMerge: vi.fn(),
}))

const url = 'https://github.com/acme/site/pull/7'
const place = { taskId: 't', repoId: 'r', cwd: tmpdir() }
const ask = { kind: 'auto-merge', method: 'squash', deleteBranch: true } as const
const check = (state: ForgeCheck['state']) => ({ name: 'CI', state }) as ForgeCheck

let pr: PullRequestInfo
let options: MergeOptions
let time: number
let waits: MergeWaits
let kept: unknown
let merged: ReturnType<typeof vi.fn<MergeWaits['merged']>>
const actions = () => vi.mocked(forge.pullRequestAction).mock.calls.map((call) => call[2])
const merges = () => actions().filter((action) => action.kind === 'merge')
const named = (name: string, state: ForgeCheck['state'] = 'failure') => ({ name, state, url: null })
/** The named failures never gave a verdict, for this reason. */
const unjudged = (why: 'cancelled' | 'no-runner', ...names: string[]) =>
  vi
    .mocked(forge.noVerdictChecks)
    .mockImplementation(async (_cwd, checks) =>
      checks.filter((c) => c.state === 'failure' && names.includes(c.name)).map((c) => ({ check: c, why })),
    )
const later = async (ms = 60_000) => {
  time += ms
  await waits.tick()
}

beforeEach(() => {
  vi.resetAllMocks()
  time = 1_000_000
  pr = {
    number: 7,
    title: 'Fix',
    url,
    state: 'open',
    draft: false,
    baseBranch: 'main',
    headBranch: 'fix',
    headCommit: 'aaa',
    author: 'me',
    reviewDecision: null,
    checks: [check('pending')],
  }
  options = { methods: ['squash'], blockers: [], canDeleteBranch: true }
  vi.mocked(forge.serviceOf).mockResolvedValue('github')
  vi.mocked(forge.noVerdictChecks).mockResolvedValue([])
  vi.mocked(forge.pullRequestStatus).mockImplementation(async () => ({ availability: 'ready', pullRequest: pr }))
  vi.mocked(forge.repositoryAccount).mockResolvedValue({ login: 'me' } as never)
  vi.mocked(forge.mergeOptions).mockImplementation(async () => options)
  vi.mocked(forge.pullRequestAction).mockImplementation(async (_cwd, _url, action) => {
    if (action.kind === 'auto-merge') throw new Error('Auto merge is not allowed for this repository')
  })
  kept = undefined
  start()
})

/** A host starting over the same saved state. */
function start() {
  waits = new MergeWaits(
    {
      getAppState: <T>(_key: string, fallback: T) => (kept as T) ?? fallback,
      setAppState: (_key: string, value: unknown) => void (kept = value),
      getRepository: () => ({ root: tmpdir() }) as never,
    },
    () => {},
    async () => {},
    () => time,
  )
  merged = vi.fn<MergeWaits['merged']>()
  waits.merged = merged
}
afterEach(() => vi.restoreAllMocks())

describe('merge when checks pass without the service’s auto merge', () => {
  it('waits for the checks, then merges the commit that passed', async () => {
    const held = await waits.act(place, url, ask)
    expect(held).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.checks } })
    await later()
    expect(merges()).toEqual([])
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(merges()).toEqual([{ kind: 'merge', method: 'squash', deleteBranch: true, head: 'aaa' }])
    expect(merged).toHaveBeenCalledWith(expect.objectContaining(place), url, 'main')
    expect(waits.current(url)).toBeNull()
  })

  it('tells the thread once when something other than failing checks holds the merge', async () => {
    const gaveUp = vi.fn<MergeWaits['gaveUp']>()
    waits.gaveUp = gaveUp
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('success')], mergeable: 'behind' }
    await later()
    await later()
    expect(gaveUp).toHaveBeenCalledTimes(1)
    expect(gaveUp).toHaveBeenCalledWith(expect.objectContaining(place), url, { text: MERGE_WAIT.holdBehind }, 'behind')
  })

  it('leaves failing checks to the watch, which wakes the thread itself', async () => {
    const gaveUp = vi.fn<MergeWaits['gaveUp']>()
    waits.gaveUp = gaveUp
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('failure')] }
    await later()
    expect(gaveUp).not.toHaveBeenCalled()
  })

  it('goes on hold when a check fails, naming it, then merges by itself once', async () => {
    const failing = vi.fn()
    waits.checksFailed = failing
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [named('Tests (3 of 3)'), named('Lint')] }
    await later()
    await later()
    expect(failing).toHaveBeenCalledTimes(1)
    expect(merges()).toEqual([])
    expect(waits.current(url)).toMatchObject({
      state: 'waiting',
      note: { text: MERGE_WAIT.holdFailedMore, values: { '0': 'Tests (3 of 3)', '1': '1' } },
      hold: { reason: 'checks', checks: [{ name: 'Tests (3 of 3)' }, { name: 'Lint' }] },
    })
    pr = { ...pr, checks: [named('Tests (3 of 3)', 'pending'), named('Lint', 'pending')] }
    await later()
    expect(waits.current(url)?.hold).toBeUndefined()
    pr = { ...pr, checks: [named('Tests (3 of 3)', 'success'), named('Lint', 'success')] }
    await later()
    await later()
    expect(merges()).toHaveLength(1)
    expect(waits.current(url)).toBeNull()
  })

  it('takes a merge asked for while a check fails, and merges the commit that fixed it', async () => {
    pr = { ...pr, checks: [check('failure')] }
    expect(await waits.act(place, url, ask)).toMatchObject({ state: 'waiting', hold: { reason: 'checks' } })
    pr = { ...pr, headCommit: 'bbb', checks: [check('pending')] }
    await later()
    expect(waits.current(url)?.hold).toBeUndefined()
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(merges()).toEqual([expect.objectContaining({ head: 'bbb' })])
  })

  it('stays on hold across a restart, with the thread at work on it', async () => {
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('failure')] }
    await later()
    start()
    expect(waits.current(url)?.hold).toMatchObject({ reason: 'checks' })
    waits.worker = () => ({ taskId: 'w', title: 'Fix login' })
    expect(waits.current(url)?.hold).toMatchObject({ worker: { taskId: 'w' } })
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(merges()).toHaveLength(1)
  })

  it('still reads a merge an earlier version stopped at a failed check', () => {
    const { hold: _hold, ...old } = {
      hold: 0,
      id: 'old',
      url,
      ...place,
      state: 'failed',
      note: { text: MERGE_WAIT.failing },
    }
    kept = [{ ...old, method: 'squash', deleteBranch: true, retry: true, mine: true }]
    start()
    expect(waits.current(url)).toMatchObject({ state: 'failed', note: { text: MERGE_WAIT.failing }, retry: true })
    expect(waits.current(url)?.hold).toBeUndefined()
  })

  it.each([
    ['conflicts', { mergeable: 'conflicts' }],
    ['behind', { mergeable: 'behind' }],
    ['draft', { draft: true }],
  ] as const)('holds the merge while the pull request is at %s, then makes it', async (reason, change) => {
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('success')], ...change }
    await later()
    expect(waits.current(url)).toMatchObject({ state: 'waiting', hold: { reason } })
    pr = { ...pr, draft: false, mergeable: 'clean' }
    await waits.recheck(url)
    expect(merges()).toHaveLength(1)
  })

  it('counts its thread as waiting on checks only while nothing is in the way', async () => {
    await waits.act(place, url, ask)
    expect(waits.holdsFor('t')).toBe(true)
    pr = { ...pr, checks: [check('failure')] }
    await later()
    expect(waits.holdsFor('t')).toBe(false)
  })

  it('keeps waiting through a re-run of the failed checks, then merges', async () => {
    let rerunning = true
    waits.rerunning = () => rerunning
    pr = { ...pr, checks: [check('failure')] }
    expect(await waits.act(place, url, ask)).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.checks } })
    await later()
    expect(waits.current(url)?.state).toBe('waiting')
    rerunning = false
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(merges()).toHaveLength(1)
  })

  it('keeps waiting while branch protection blocks it', async () => {
    pr = { ...pr, checks: [check('success')] }
    options = { ...options, blockers: ['The branch’s rules require a review.'] }
    expect(await waits.act(place, url, ask)).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.review } })
    expect(merges()).toEqual([])
  })

  it('does not merge a head before its checks had time to appear', async () => {
    pr = { ...pr, checks: [] }
    expect(await waits.act(place, url, ask)).toMatchObject({ note: { text: MERGE_WAIT.starting } })
    await later(3 * 60_000)
    expect(merges()).toHaveLength(1)
  })

  it('never merges new commits on someone else’s pull request', async () => {
    pr = { ...pr, author: 'them' }
    await waits.act(place, url, ask)
    pr = { ...pr, headCommit: 'bbb', checks: [check('success')] }
    await later()
    expect(merges()).toEqual([])
    expect(waits.current(url)).toMatchObject({ state: 'waiting', hold: { reason: 'moved', others: true } })
    await later()
    expect(merges()).toEqual([])
    // The person says yes to what they see now: the same wait goes on, and nothing newer is merged.
    const { id } = waits.current(url)!
    await waits.act(place, url, ask)
    expect(merges()).toEqual([expect.objectContaining({ head: 'bbb' })])
    expect(id).toBeTruthy()
  })

  it('keeps one wait through the new yes someone else’s new commits need', async () => {
    pr = { ...pr, author: 'them' }
    const { id } = (await waits.act(place, url, ask))!
    pr = { ...pr, headCommit: 'bbb' }
    await later()
    expect(await waits.act(place, url, ask)).toMatchObject({ id, state: 'waiting' })
    expect(waits.current(url)?.hold).toBeUndefined()
  })

  it('stops when cancelled', async () => {
    const changed = vi.fn()
    waits.updated = changed
    await waits.act(place, url, ask)
    await waits.stop(url)
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'cancelled' }))
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(merges()).toEqual([])
  })

  it('refuses in plain words, saying when another try cannot help', async () => {
    vi.mocked(forge.pullRequestAction).mockRejectedValue(new Error('Squash merges are not allowed on this repository.'))
    await expect(waits.act(place, url, { ...ask, kind: 'merge' })).rejects.toMatchObject({
      message: MERGE_WAIT.method,
      retry: false,
    })
    expect(plainMergeRefusal('GraphQL: something odd (mergePullRequest)').note.text).toBe(MERGE_WAIT.refused)
  })
})

describe('a check that never gave a verdict', () => {
  const macos = 'Check (macos-15)'
  const results = async (...checks: ForgeCheck[]) => {
    pr = { ...pr, checks }
    await later()
  }
  const hold = async (why: 'cancelled' | 'no-runner' = 'cancelled') => {
    unjudged(why, macos)
    await waits.act(place, url, ask)
    await results(named(macos), named('Lint', 'success'))
  }

  it.each([
    ['cancelled', MERGE_WAIT.cancelledCheck],
    ['no-runner', MERGE_WAIT.noRunner],
  ] as const)('keeps a %s check queued, then merges once it passes', async (why, text) => {
    await hold(why)
    expect(waits.current(url)).toMatchObject({
      state: 'waiting',
      note: { text, values: { '0': 'GitHub', '1': macos } },
    })
    expect(merges()).toEqual([])
    await results(named(macos, 'success'), named('Lint', 'success'))
    await later()
    expect(merges()).toHaveLength(1)
  })

  it('is on hold for the failure when the re-run really fails', async () => {
    await hold()
    unjudged('cancelled')
    await results(named(macos))
    expect(waits.current(url)).toMatchObject({
      state: 'waiting',
      hold: { reason: 'checks' },
      note: { values: { '0': macos } },
    })
    expect(merges()).toEqual([])
  })

  it('is on hold beside a failed check, naming only that one', async () => {
    unjudged('cancelled', macos)
    await waits.act(place, url, ask)
    await results(named(macos), named('Lint'))
    expect(waits.current(url)).toMatchObject({ hold: { reason: 'checks', checks: [{ name: 'Lint' }] } })
  })

  it('does not merge while its re-run is missing from the list', async () => {
    await hold()
    await results(named('Lint', 'success'))
    expect(merges()).toEqual([])
    await results(named(macos, 'success'), named('Lint', 'success'))
    expect(merges()).toHaveLength(1)
  })

  it('does not merge while the re-run of a failed check is missing from the list, also after a restart', async () => {
    await waits.act(place, url, ask)
    await results(named('Tests'), named('Lint', 'success'))
    expect(waits.current(url)).toMatchObject({ hold: { reason: 'checks', checks: [{ name: 'Tests' }] } })
    await results(named('Lint', 'success'))
    expect(merges()).toEqual([])
    start()
    await later()
    expect(merges()).toEqual([])
    await results(named('Tests', 'success'), named('Lint', 'success'))
    expect(merges()).toHaveLength(1)
  })

  it('does not wait on new commits for a check that only failed on the ones before', async () => {
    await waits.act(place, url, ask)
    await results(named('Tests'), named('Lint', 'success'))
    pr = { ...pr, headCommit: 'bbb' }
    await results(named('Lint', 'success'))
    await later()
    expect(merges()).toHaveLength(1)
  })

  it('says after a while that no result has come, and stays queued past the usual limit', async () => {
    await hold()
    await later(31 * 60_000)
    expect(waits.current(url)).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.noResult } })
    await later(8 * 24 * 60 * 60_000)
    expect(waits.current(url)?.state).toBe('waiting')
  })

  it('still needs a new yes for new commits on someone else’s pull request', async () => {
    pr = { ...pr, author: 'them' }
    await hold()
    pr = { ...pr, headCommit: 'bbb' }
    await later()
    expect(waits.current(url)).toMatchObject({ hold: { reason: 'moved' } })
    expect(merges()).toEqual([])
  })

  it('stays queued across a restart of the host', async () => {
    await hold()
    start()
    expect(waits.current(url)).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.cancelledCheck } })
    await results(named(macos, 'success'))
    expect(merges()).toHaveLength(1)
  })

  it('can be cancelled by the person', async () => {
    await hold()
    await waits.stop(url)
    await results(named(macos, 'success'))
    expect(waits.current(url)).toBeNull()
    expect(merges()).toEqual([])
  })
})

describe('a merge the service holds', () => {
  const armed = () => actions().filter((action) => action.kind === 'auto-merge')
  beforeEach(() => {
    vi.mocked(forge.pullRequestAction).mockResolvedValue()
    pr = { ...pr, autoMerge: true }
  })

  it('shows the same states and leaves the merge to it', async () => {
    expect(await waits.act(place, url, ask)).toMatchObject({ state: 'waiting', by: 'service' })
    pr = { ...pr, checks: [check('failure')] }
    await later(3 * 60_000)
    expect(waits.current(url)).toMatchObject({ state: 'waiting', by: 'service', hold: { reason: 'checks' } })
    pr = { ...pr, checks: [check('success')] }
    await later(3 * 60_000)
    expect(waits.current(url)).toMatchObject({ state: 'waiting', note: { text: MERGE_WAIT.service } })
    const updated = vi.fn()
    waits.updated = updated
    pr = { ...pr, state: 'merged' }
    await later(3 * 60_000)
    expect(merges()).toEqual([])
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({ state: 'merged' }))
  })

  it('is called off there when cancelled, and over when turned off there', async () => {
    await waits.act(place, url, ask)
    await waits.stop(url)
    expect(forge.cancelAutoMerge).toHaveBeenCalledTimes(1)
    await waits.act(place, url, ask)
    pr = { ...pr, autoMerge: false }
    await later(3 * 60_000)
    expect(waits.current(url)).toBeNull()
    expect(armed()).toHaveLength(2)
  })

  it('gives GitLab a merge only once no pipeline fails, and again after GitLab let go of it', async () => {
    vi.mocked(forge.serviceOf).mockResolvedValue('gitlab')
    pr = { ...pr, autoMerge: false, checks: [check('failure')] }
    expect(await waits.act(place, url, ask)).toMatchObject({ state: 'waiting', hold: { reason: 'checks' } })
    await later()
    expect(armed()).toEqual([])
    pr = { ...pr, headCommit: 'bbb', checks: [check('pending')] }
    await later()
    expect(armed()).toHaveLength(1)
    pr = { ...pr, checks: [check('failure')] }
    await later(3 * 60_000)
    expect(waits.current(url)?.hold).toMatchObject({ reason: 'checks' })
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(armed()).toHaveLength(2)
  })
})

it('goes by what was read before while nothing changed, and reads again before it merges', async () => {
  let mark = 'a'
  let read = pr
  const status = () => ({ availability: 'ready' as const, pullRequest: read })
  waits.reader = {
    look: async () => {},
    status: async () => {
      if (mark !== 'a') read = pr
      return status()
    },
  }
  pr = read = { ...pr, checks: [check('success')] }
  options = { ...options, blockers: ['Waiting for a review.'] }
  await waits.act(place, url, ask)
  vi.mocked(forge.pullRequestStatus).mockClear()
  vi.mocked(forge.mergeOptions).mockClear()
  await later()
  await later()
  expect(forge.pullRequestStatus).not.toHaveBeenCalled()
  // The branch's rules are read when it is asked for, not on every round.
  expect(forge.mergeOptions).not.toHaveBeenCalled()
  // Everything passes, but new commits from someone else arrived after the shared read.
  options = { ...options, blockers: [] }
  mark = 'b'
  read = { ...pr }
  pr = { ...pr, author: 'someone', checks: [check('pending')] }
  waits.reader.status = async () => ({ availability: 'ready', pullRequest: read })
  await later()
  expect(forge.pullRequestStatus).toHaveBeenCalledTimes(1)
  expect(merges()).toEqual([])
  pr = { ...pr, checks: [check('success')] }
  await later()
  expect(merges()).toHaveLength(1)
})

it('lets go of a merge that stopped once it has said why for long enough', async () => {
  await waits.act(place, url, ask)
  pr = { ...pr, state: 'closed' }
  await later()
  expect(waits.current(url)).toMatchObject({ state: 'failed' })
  await later(8 * 24 * 60 * 60_000)
  expect(waits.current(url)).not.toBeNull()
  await later(7 * 24 * 60 * 60_000)
  expect(waits.current(url)).toBeNull()
})
