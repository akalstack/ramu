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
}))

const url = 'https://github.com/acme/site/pull/7'
const place = { taskId: 't', repoId: 'r', cwd: tmpdir() }
const ask = { kind: 'auto-merge', method: 'squash', deleteBranch: true } as const
const check = (state: ForgeCheck['state']) => ({ name: 'CI', state }) as ForgeCheck

let pr: PullRequestInfo
let options: MergeOptions
let time: number
let waits: MergeWaits
let merged: ReturnType<typeof vi.fn<MergeWaits['merged']>>
const actions = () => vi.mocked(forge.pullRequestAction).mock.calls.map((call) => call[2])
const merges = () => actions().filter((action) => action.kind === 'merge')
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
  vi.mocked(forge.pullRequestStatus).mockImplementation(async () => ({ availability: 'ready', pullRequest: pr }))
  vi.mocked(forge.repositoryAccount).mockResolvedValue({ login: 'me' } as never)
  vi.mocked(forge.mergeOptions).mockImplementation(async () => options)
  vi.mocked(forge.pullRequestAction).mockImplementation(async (_cwd, _url, action) => {
    if (action.kind === 'auto-merge') throw new Error('Auto merge is not allowed for this repository')
  })
  let kept: unknown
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
})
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

  it('tells the thread once when the wait gives up for a reason other than failing checks', async () => {
    const gaveUp = vi.fn<MergeWaits['gaveUp']>()
    waits.gaveUp = gaveUp
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('success')], mergeable: 'behind' }
    await later()
    await later()
    expect(gaveUp).toHaveBeenCalledTimes(1)
    expect(gaveUp).toHaveBeenCalledWith(expect.objectContaining(place), url, { text: MERGE_WAIT.behind })
  })

  it('leaves failing checks to the watch, which wakes the thread itself', async () => {
    const gaveUp = vi.fn<MergeWaits['gaveUp']>()
    waits.gaveUp = gaveUp
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('failure')] }
    await later()
    expect(gaveUp).not.toHaveBeenCalled()
  })

  it('stops without merging when a check fails, naming it', async () => {
    await waits.act(place, url, ask)
    pr = { ...pr, checks: [check('failure')] }
    await later()
    expect(merges()).toEqual([])
    expect(waits.current(url)).toMatchObject({ state: 'failed', retry: true, note: { values: { '0': 'CI' } } })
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
    options = { ...options, blockers: ['Branch protection is blocking it. Required reviews or checks are missing.'] }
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
    expect(waits.current(url)).toMatchObject({ state: 'failed', note: { text: MERGE_WAIT.moved } })
  })

  it('stops when cancelled', async () => {
    const changed = vi.fn()
    waits.updated = changed
    await waits.act(place, url, ask)
    waits.cancel(url)
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'cancelled' }))
    pr = { ...pr, checks: [check('success')] }
    await later()
    expect(merges()).toEqual([])
  })

  it('leaves the merge to a service that takes it', async () => {
    vi.mocked(forge.pullRequestAction).mockResolvedValue()
    expect(await waits.act(place, url, ask)).toBeNull()
    expect(waits.current(url)).toBeNull()
  })

  it('does not hand GitLab a pipeline that already failed, which it would merge at once', async () => {
    vi.mocked(forge.serviceOf).mockResolvedValue('gitlab')
    pr = { ...pr, checks: [check('failure')] }
    await expect(waits.act(place, url, ask)).rejects.toThrow('Checks failed: CI.')
    expect(actions()).toEqual([])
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
