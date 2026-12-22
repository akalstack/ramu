import { beforeEach, expect, it, vi } from 'vitest'
import { githubGraphql, githubRest } from '../src/workspace/forge/github'
import { rerunChecks } from '../src/workspace/forge/githubPulls'

vi.mock('../src/workspace/forge/github', () => ({
  ForgeError: class extends Error {},
  githubAvailability: vi.fn(),
  githubRest: vi.fn(),
  githubGraphql: vi.fn(),
  forgeRemoteOf: vi.fn(async () => ({ origin: 'github.com', owner: 'o', repo: 'r' })),
}))

const url = 'https://github.com/o/r/pull/7'
interface Run {
  id: number
  conclusion: string | null
  attempt?: number
  workflow?: number
  created?: string
  jobs?: (string | null)[]
}
let runs: Run[]
let refuse: Record<number, string>
const restarts = () =>
  vi
    .mocked(githubRest)
    .mock.calls.filter((call) => call[1] === 'POST')
    .map((call) => call[2])

beforeEach(() => {
  vi.mocked(githubRest).mockReset()
  refuse = {}
  vi.mocked(githubGraphql).mockResolvedValue({ repository: { pullRequest: { headRefOid: 'aaa' } } } as never)
  vi.mocked(githubRest).mockImplementation(async (_cwd, method, path) => {
    const id = Number(/\/runs\/(\d+)\//.exec(path)?.[1])
    if (method === 'POST') {
      if (refuse[id]) throw new Error(refuse[id])
      return null as never
    }
    if (id) return { jobs: runs.find((run) => run.id === id)!.jobs!.map((conclusion) => ({ conclusion })) } as never
    expect(path).toContain('head_sha=aaa')
    return {
      workflow_runs: runs.map((run) => ({
        id: run.id,
        workflow_id: run.workflow ?? run.id,
        event: 'pull_request',
        run_attempt: run.attempt ?? 1,
        created_at: run.created ?? '2026-12-01T00:00:00Z',
        status: run.conclusion ? 'completed' : 'in_progress',
        conclusion: run.conclusion,
      })),
    } as never
  })
})

it('counts runs already going again as running, without restarting anything', async () => {
  runs = [
    { id: 1, conclusion: null, attempt: 2, jobs: ['success', null] },
    { id: 2, conclusion: null, attempt: 2, jobs: [null] },
  ]
  expect(await rerunChecks('/repo', url)).toEqual({ restarted: 0, later: [], running: 2, refused: [] })
  expect(restarts()).toEqual([])
})

it('restarts the runs that ended and names the one whose failed job must wait for the rest', async () => {
  runs = [
    { id: 1, conclusion: 'failure' },
    { id: 2, conclusion: null, attempt: 3, jobs: ['cancelled', null] },
    { id: 3, conclusion: 'success' },
  ]
  expect(await rerunChecks('/repo', url)).toEqual({ restarted: 1, later: ['2:3'], running: 0, refused: [] })
  expect(restarts()).toEqual(['/repos/o/r/actions/runs/1/rerun-failed-jobs'])
})

it('reports a partial refusal beside the runs that restarted', async () => {
  runs = [
    { id: 1, conclusion: 'failure' },
    { id: 2, conclusion: 'timed_out' },
    { id: 3, conclusion: 'failure' },
  ]
  refuse = { 2: 'Unable to retry this workflow run', 3: 'This workflow is already running' }
  const report = await rerunChecks('/repo', url)
  expect(report).toMatchObject({ restarted: 1, running: 1 })
  expect(report.refused.map(String)).toEqual(['Error: Unable to retry this workflow run'])
})

it('restarts only the attempts it is limited to', async () => {
  runs = [
    { id: 1, conclusion: 'failure', attempt: 2 },
    { id: 2, conclusion: 'failure' },
  ]
  expect(await rerunChecks('/repo', url, ['1:1', '2:1'])).toMatchObject({ restarted: 1 })
  expect(restarts()).toEqual(['/repos/o/r/actions/runs/2/rerun-failed-jobs'])
})

it('leaves a cancelled run alone once a newer run of the same workflow replaced it', async () => {
  runs = [
    { id: 2, workflow: 9, conclusion: 'success', created: '2026-12-01T00:05:00Z' },
    { id: 1, workflow: 9, conclusion: 'cancelled', created: '2026-12-01T00:00:00Z' },
  ]
  expect(await rerunChecks('/repo', url)).toEqual({ restarted: 0, later: [], running: 0, refused: [] })
})
