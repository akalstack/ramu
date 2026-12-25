import { beforeEach, expect, it, vi } from 'vitest'
import { githubRest } from '../src/workspace/forge/github'
import { noVerdictChecks } from '../src/workspace/forge/githubPulls'

vi.mock('../src/workspace/forge/github', () => ({
  ForgeError: class extends Error {},
  githubAvailability: vi.fn(),
  githubRest: vi.fn(),
  githubGraphql: vi.fn(),
  forgeRemoteOf: vi.fn(),
}))

const NOT_ACQUIRED = 'The job was not acquired by Runner of type hosted even after multiple attempts'
let next = 0
let job: { conclusion: string; steps: string[]; notes: string[] }

/** Each check is its own job, as each attempt is on GitHub: a finished job's answer is kept. */
const check = () => ({
  name: 'Check (macos-15)',
  state: 'failure' as const,
  url: `https://github.com/o/r/actions/runs/1/job/${++next}`,
})
const why = async (conclusion: string, steps: string[] = [], notes: string[] = []) => {
  job = { conclusion, steps, notes }
  return (await noVerdictChecks('/repo', [check()]))[0]?.why ?? null
}

beforeEach(() => {
  vi.mocked(githubRest)
    .mockReset()
    .mockImplementation(async (_cwd, _method, path) =>
      path.endsWith('/annotations')
        ? (job.notes.map((message) => ({ message })) as never)
        : ({
            status: 'completed',
            conclusion: job.conclusion,
            steps: job.steps.map((conclusion) => ({ conclusion })),
          } as never),
    )
})

it('tells a job that never ran or was cancelled from one that failed', async () => {
  expect(await why('cancelled', [], [NOT_ACQUIRED])).toBe('no-runner')
  expect(await why('failure', [], [NOT_ACQUIRED])).toBe('no-runner')
  expect(await why('cancelled', ['success', 'cancelled'], ['The operation was canceled.'])).toBe('cancelled')
})

it('counts anything unclear as a failure', async () => {
  expect(await why('failure')).toBeNull()
  expect(await why('failure', ['success', 'cancelled'])).toBeNull()
  expect(await why('cancelled', ['success', 'failure'])).toBeNull()
  expect(await why('cancelled', ['cancelled'], ['The job has exceeded the maximum execution time of 30m0s'])).toBeNull()
  expect(await why('failure', ['cancelled'], ['Process completed with exit code 1.'])).toBeNull()
  expect(await why('timed_out')).toBeNull()
  // Another service's check has no job to read.
  expect(await noVerdictChecks('/repo', [{ name: 'ci', state: 'failure', url: 'https://ci.example/1' }])).toEqual([])
})

it('asks again after trouble reaching GitHub, and takes a refused read as a failure', async () => {
  vi.mocked(githubRest).mockRejectedValue(new Error('HTTP 502: Bad gateway'))
  await expect(noVerdictChecks('/repo', [check()])).rejects.toThrow('502')
  vi.mocked(githubRest).mockRejectedValue(new Error('HTTP 403: Resource not accessible'))
  expect(await noVerdictChecks('/repo', [check()])).toEqual([])
})
