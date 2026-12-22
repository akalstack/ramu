import { tmpdir } from 'node:os'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CHECKS_RERUN } from '@ramu/shared/checksRerun'
import type { ChecksRerun, ForgeCheck, PullRequestInfo } from '@ramu/shared/types'
import { ChecksReruns } from '../src/background/checksReruns'
import type { RerunReport } from '../src/workspace/forge/adapter'
import * as forge from '../src/workspace/forge'

vi.mock('../src/workspace/forge', () => ({
  rerunChecks: vi.fn(),
  pullRequestStatus: vi.fn(),
  repositoryAccount: vi.fn(),
}))

const url = 'https://github.com/acme/site/pull/7'
const place = { taskId: 't', repoId: 'r', cwd: tmpdir() }
const ci = (state: ForgeCheck['state'], name = 'CI'): ForgeCheck => ({
  name,
  state,
  url: 'https://github.com/acme/site/actions/runs/1/job/2',
})
const vercel: ForgeCheck = { name: 'Vercel', state: 'failure', url: 'https://vercel.com/acme/1' }

let pr: PullRequestInfo
let report: Partial<RerunReport>
let time: number
let stored: unknown
let reruns: ChecksReruns
let seen: ChecksRerun[]
const guard = vi.fn(async () => {})
const service = () => {
  const made = new ChecksReruns(
    {
      getAppState: <T>(_key: string, fallback: T) => (stored as T) ?? fallback,
      setAppState: (_key: string, value: unknown) => void (stored = JSON.parse(JSON.stringify(value))),
      getRepository: () => ({ root: tmpdir() }) as never,
    },
    () => {},
    guard,
    () => time,
  )
  made.updated = (rerun) => seen.push(rerun)
  return made
}
const later = async (ms = 60_000) => {
  time += ms
  await reruns.tick()
}
const asks = () => vi.mocked(forge.rerunChecks).mock.calls.length

beforeEach(() => {
  vi.resetAllMocks()
  time = 1_000_000
  stored = undefined
  seen = []
  report = {}
  pr = { number: 7, url, state: 'open', headCommit: 'aaa', checks: [ci('failure')] } as PullRequestInfo
  vi.mocked(forge.pullRequestStatus).mockImplementation(async () => ({ availability: 'ready', pullRequest: pr }))
  vi.mocked(forge.repositoryAccount).mockResolvedValue({ login: 'me' } as never)
  vi.mocked(forge.rerunChecks).mockImplementation(async () => ({
    restarted: 0,
    later: [],
    running: 0,
    refused: [],
    ...report,
  }))
  reruns = service()
})

describe('asking to re-run failed checks', () => {
  it('is done, calmly, when the checks are already running again', async () => {
    // The service still lists the old failure for a moment after a restart.
    report = { running: 2 }
    expect(await reruns.act(place, url)).toMatchObject({ state: 'done', note: { text: CHECKS_RERUN.running } })
    pr.checks = [ci('pending')]
    report = {}
    expect(await reruns.act(place, url)).toMatchObject({ state: 'done', note: { text: CHECKS_RERUN.running } })
    expect(reruns.current(url)).toBeNull()
  })

  it('says so when everything passed since', async () => {
    pr.checks = [ci('success')]
    expect(await reruns.act(place, url)).toMatchObject({ state: 'done', note: { text: CHECKS_RERUN.passed } })
  })

  it('names and links checks of another service, with no other try', async () => {
    pr.checks = [ci('success'), vercel]
    expect(await reruns.act(place, url)).toMatchObject({
      state: 'failed',
      retry: false,
      note: { text: CHECKS_RERUN.elsewhere, values: { '0': 'Vercel' } },
      checks: [{ name: 'Vercel', url: vercel.url }],
    })
  })

  it('reports a partial refusal with what did restart', async () => {
    report = { restarted: 2, refused: [new Error('HTTP 403')] }
    expect(await reruns.act(place, url)).toMatchObject({
      state: 'failed',
      note: { text: CHECKS_RERUN.partial, values: { '0': '2', '1': '3', '2': 'HTTP 403' } },
    })
  })

  it('offers another try after a partial refusal only while one of the refused runs could still restart', async () => {
    const old = new Error('Unable to retry this workflow run because it was created over a month ago')
    report = { restarted: 1, refused: [old] }
    expect(await reruns.act(place, url)).toMatchObject({ state: 'failed', retry: false })
    report = { restarted: 1, refused: [old, new Error('HTTP 502')] }
    const mixed = await reruns.act(place, url)
    expect(mixed).toMatchObject({ state: 'failed', note: { values: { '2': 'HTTP 502' } } })
    expect(mixed.retry).toBeUndefined()
  })

  it('keeps a real error a failure that can be tried again, reading the service afresh', async () => {
    vi.mocked(forge.rerunChecks).mockRejectedValueOnce(new Error('fetch failed'))
    const failed = await reruns.act(place, url)
    expect(failed).toMatchObject({ state: 'failed', note: { text: 'fetch failed' } })
    expect(failed.retry).toBeUndefined()
    report = { restarted: 1 }
    expect(await reruns.act(place, url)).toMatchObject({ state: 'done', note: { text: CHECKS_RERUN.restarted } })
  })

  it('offers no other try when the run is too old to restart', async () => {
    report = { refused: [new Error('Unable to retry this workflow run because it was created over a month ago')] }
    expect(await reruns.act(place, url)).toMatchObject({ state: 'failed', retry: false })
  })
})

describe('a failed job in a run that is still going', () => {
  beforeEach(async () => {
    report = { later: ['5:1'], restarted: 1 }
    expect(await reruns.act(place, url)).toMatchObject({ state: 'waiting', note: { text: CHECKS_RERUN.waiting } })
  })

  it('waits across a restart of the server, then re-runs only that run, once', async () => {
    reruns = service()
    await later()
    expect(reruns.current(url)?.state).toBe('waiting')
    expect(reruns.holdsFor('t')).toBe(true)
    report = { restarted: 1 }
    await later()
    expect(vi.mocked(forge.rerunChecks).mock.lastCall).toEqual([place.cwd, url, ['5:1']])
    expect(guard).toHaveBeenCalled()
    expect(seen.at(-1)).toMatchObject({ state: 'done', note: { text: CHECKS_RERUN.restarted } })
    const before = asks()
    // The re-run failing is news for the person, never a reason to start it again.
    await later(10 * 60_000)
    expect(asks()).toBe(before)
  })

  it('drops the ask when a new commit arrives', async () => {
    pr.headCommit = 'bbb'
    const before = asks()
    await later()
    expect(asks()).toBe(before)
    expect(seen.at(-1)).toMatchObject({ state: 'cancelled', note: { text: CHECKS_RERUN.moved } })
    expect(reruns.current(url)).toBeNull()
  })

  it('drops the ask when the pull request closes', async () => {
    pr.state = 'closed'
    await later()
    expect(seen.at(-1)).toMatchObject({ state: 'cancelled', note: { text: CHECKS_RERUN.closed } })
  })

  it('starts nothing once cancelled', async () => {
    reruns.cancel(url)
    const before = asks()
    await later()
    expect(asks()).toBe(before)
    expect(seen.at(-1)?.state).toBe('cancelled')
  })

  it('settles when another route restarted the run first', async () => {
    report = {}
    pr.checks = [ci('pending')]
    await later()
    expect(seen.at(-1)).toMatchObject({ state: 'done', note: { text: CHECKS_RERUN.restarted } })
  })

  it('tries a refused restart a few times before it says why', async () => {
    report = { refused: [new Error('HTTP 502')] }
    await later()
    await later()
    expect(reruns.current(url)?.state).toBe('waiting')
    await later()
    // One of the two runs had restarted when asked.
    expect(seen.at(-1)).toMatchObject({ state: 'failed', note: { text: CHECKS_RERUN.partial } })
  })

  it('keeps the same ask when it is made again', async () => {
    const id = reruns.current(url)!.id
    expect((await reruns.act(place, url)).id).toBe(id)
  })
})

describe('a failed row', () => {
  const fail = async () => {
    vi.mocked(forge.rerunChecks).mockRejectedValueOnce(new Error('fetch failed'))
    const failed = await reruns.act(place, url)
    return reruns.follow(place, url, '', failed)
  }

  it.each([
    ['restart', 'pending', CHECKS_RERUN.running],
    ['pass', 'success', CHECKS_RERUN.passed],
  ] as const)('clears by itself once the checks %s by any route', async (_what, state, text) => {
    const { id } = await fail()
    await later()
    expect(seen).toEqual([])
    pr.checks = [ci(state)]
    await later(2 * 60_000)
    expect(seen.at(-1)).toMatchObject({ id, state: 'done', note: { text } })
    expect(reruns.current(url)).toBeNull()
  })

  it('never restarts anything by itself', async () => {
    await fail()
    const before = asks()
    await later(10 * 60_000)
    expect(asks()).toBe(before)
  })
})

it('expects the old failure to pass only while a re-run waits or has just started', async () => {
  expect(reruns.expected(url)).toBe(false)
  report = { restarted: 1 }
  await reruns.act(place, url)
  expect(reruns.expected(url)).toBe(true)
  time += 3 * 60_000
  expect(reruns.expected(url)).toBe(false)
})
