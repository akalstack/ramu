import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { RoutineService, routineSchema, routineTransferSchema, ruleSchema } from '../src/background/routines'
import {
  CHECK_IDLE_MS,
  CHECK_PERMISSION_MS,
  CHECK_POLL_MS,
  CheckTriggers,
  runVerdict,
  type CheckRepository,
  type CheckTriggerHost,
} from '../src/background/checkTriggers'
import type { CiRun } from '../src/workspace/forge/adapter'
import { ForgeError, githubCiJob, githubCiRun } from '../src/workspace/forge/github'
import { gitlabCiJob, gitlabCiRun } from '../src/workspace/forge/gitlab'
import { bitbucketCiJob, bitbucketCiRun, branchCiRuns as bitbucketBranchCiRuns } from '../src/workspace/forge/bitbucket'
import { azureCiJob, azureCiRun, branchCiRuns as azureBranchCiRuns } from '../src/workspace/forge/azure'
import { DEFAULT_AGENT_SETTINGS, type CheckTrigger, type ForgeService, type RoutineInput } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'

const SAVED = Date.parse('2026-12-01T10:00:00Z')
const iso = (at: number) => new Date(at).toISOString()
const queued = SAVED - 10 * 60_000

/**
 * Each host's own API answers, read through its adapter's mapping into the shared run shape: a run that failed on its
 * own work, and one whose job no runner took. `id` tells two runs apart.
 */
const HOSTS: Record<
  ForgeService,
  { failed: (id: number, at: number) => CiRun; outage: (id: number, at: number) => CiRun; job: string }
> = {
  github: {
    job: 'test (ubuntu)',
    failed: (id, at) =>
      githubCiRun(
        {
          id,
          status: 'completed',
          conclusion: 'failure',
          name: 'CI',
          head_sha: 'a1b2c3d4e5f6a7b8',
          html_url: `https://github.com/acme/app/actions/runs/${id}`,
          run_attempt: 1,
          created_at: iso(queued),
          updated_at: iso(at),
        },
        [
          githubCiJob({ id: 1, name: 'test (ubuntu)', status: 'completed', conclusion: 'failure', runner_id: 7 }),
          githubCiJob({ id: 2, name: 'lint', status: 'completed', conclusion: 'success', runner_id: 7 }),
        ],
      ),
    outage: (id, at) =>
      githubCiRun(
        { id, status: 'completed', conclusion: 'failure', name: 'CI', created_at: iso(queued), updated_at: iso(at) },
        [
          githubCiJob(
            { id: 3, name: 'test (macos)', status: 'completed', conclusion: 'failure', runner_id: null, steps: [] },
            'The job was not acquired by Runner of type hosted even after multiple attempts',
          ),
        ],
      ),
  },
  gitlab: {
    job: 'rspec',
    failed: (id, at) =>
      gitlabCiRun(
        {
          id,
          status: 'failed',
          sha: 'a1b2c3d4e5f6a7b8',
          web_url: `https://gitlab.com/acme/app/-/pipelines/${id}`,
          created_at: iso(queued),
          updated_at: iso(at),
        },
        [gitlabCiJob({ id: 1, name: 'rspec', status: 'failed', started_at: iso(queued) })],
      ),
    outage: (id, at) =>
      gitlabCiRun({ id, status: 'failed', created_at: iso(queued), updated_at: iso(at) }, [
        gitlabCiJob({ id: 2, name: 'rspec', status: 'failed', failure_reason: 'runner_system_failure' }),
      ]),
  },
  bitbucket: {
    job: 'Test',
    failed: (id, at) =>
      bitbucketCiRun(
        { workspace: 'acme', slug: 'app' },
        {
          uuid: `{p-${id}}`,
          build_number: id,
          state: { name: 'COMPLETED', result: { name: 'FAILED' } },
          target: { ref_name: 'main', commit: { hash: 'a1b2c3d4e5f6a7b8' } },
          created_on: iso(queued),
          completed_on: iso(at),
        },
        [
          bitbucketCiJob(
            {
              uuid: '{s-1}',
              name: 'Test',
              state: { name: 'COMPLETED', result: { name: 'FAILED' } },
              started_on: iso(queued),
            },
            queued,
          ),
        ],
      ),
    outage: (id, at) =>
      bitbucketCiRun(
        { workspace: 'acme', slug: 'app' },
        {
          uuid: `{p-${id}}`,
          build_number: id,
          state: { name: 'COMPLETED', result: { name: 'FAILED' } },
          created_on: iso(queued),
          completed_on: iso(at),
        },
        [
          bitbucketCiJob(
            { uuid: '{s-2}', name: 'Test', state: { name: 'COMPLETED', result: { name: 'FAILED' } } },
            queued,
          ),
        ],
      ),
  },
  azure: {
    job: 'Test',
    failed: (id, at) =>
      azureCiRun(
        {
          id,
          status: 'completed',
          result: 'failed',
          sourceVersion: 'a1b2c3d4e5f6a7b8',
          queueTime: iso(queued),
          finishTime: iso(at),
          definition: { name: 'app-ci' },
          _links: { web: { href: `https://dev.azure.com/acme/web/_build/results?buildId=${id}` } },
        },
        [
          azureCiJob(
            {
              type: 'Job',
              name: 'Test',
              state: 'completed',
              result: 'failed',
              startTime: iso(queued),
              workerName: 'a',
            },
            queued,
          ),
        ],
      ),
    outage: (id, at) =>
      azureCiRun({ id, status: 'completed', result: 'failed', queueTime: iso(queued), finishTime: iso(at) }, [
        azureCiJob(
          {
            type: 'Job',
            name: 'Test',
            state: 'completed',
            result: 'failed',
            issues: [
              { type: 'error', message: 'No agent found in pool Default which satisfies the specified demands' },
            ],
          },
          queued,
        ),
      ]),
  },
}

let db: Db, dir: string, ws: Workspace, service: RoutineService
let start: ReturnType<typeof vi.fn>
let repos: CheckRepository[]
/** What each `repo@branch` lists now, newest first. */
let listed: Map<string, CiRun[]>
let reads: string[]
let busy: boolean
let failRead: unknown
const host: CheckTriggerHost = {
  repositories: async (projectId) => (projectId === 'p1' ? repos : []),
  defaultBranch: async () => 'main',
  myBranches: async () => ['fix/login'],
  runs: async (repo, branch) => {
    reads.push(`${repo.repo}@${branch}`)
    if (failRead) throw failRead
    return listed.get(`${repo.repo}@${branch}`) ?? []
  },
  logs: async (_repo, run) => [`${run.name}:\n\`\`\`\nError: expected 2, got 3\n\`\`\``],
  busy: () => busy,
}

const rule = (overrides: Partial<CheckTrigger> = {}): CheckTrigger => ({
  kind: 'checks',
  targets: [],
  myPullRequests: false,
  ...overrides,
})
const input = (trigger: CheckTrigger = rule()): RoutineInput => ({
  name: 'Fix CI',
  prompt: 'Fix the failed check.',
  projectId: 'p1',
  timezone: 'Asia/Jakarta',
  rule: trigger,
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
})

function newService() {
  const agents = {
    validateSettings: async () => {},
    activeWriter: () => null,
    startReviewed: start,
    isRecoveryPending: () => false,
    providerWait: () => null,
    autoResumeOf: () => true,
    getGoal: () => null,
    queued: () => [],
    get: () => ({ id: 'session', state: 'running' }),
  } as unknown as AgentService
  return new RoutineService(db, ws, agents, () => {})
}

beforeEach(() => {
  db = openDb(':memory:')
  dir = mkdtempSync(join(tmpdir(), 'ramu-check-triggers-'))
  ws = new Workspace(db, join(dir, 'worktrees'))
  db.prepare("INSERT INTO projects (id, name, created_at) VALUES ('p1', 'App', 0)").run()
  db.prepare("INSERT INTO repositories (id, project_id, name, root) VALUES ('r1', 'p1', 'app', '/code/app')").run()
  start = vi.fn(() => ({ id: 'session' }))
  service = newService()
  repos = [{ root: '/code/app', repo: 'acme/app', host: 'github' }]
  listed = new Map()
  reads = []
  busy = false
  failRead = null
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const runsOf = (id: string) => service.runs(id).filter((run) => run.status !== 'missed')

describe.each(Object.keys(HOSTS) as ForgeService[])('a "Check failed" routine on %s', (name) => {
  const fixtures = HOSTS[name]
  beforeEach(() => {
    repos = [{ root: '/code/app', repo: 'acme/app', host: name }]
  })

  it('starts one run per failed run, again for a new run, and never twice for the same one', async () => {
    const routine = service.save(input(), undefined, SAVED)
    const triggers = new CheckTriggers(service, host)
    listed.set('acme/app@main', [fixtures.failed(101, SAVED + 30_000)])
    await triggers.poll(SAVED + 60_000)
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    const prompt = start.mock.calls[0]![2] as string
    expect(prompt.startsWith('Fix the failed check.')).toBe(true)
    expect(prompt).toContain('a failed CI run')
    expect(prompt).toContain('untrusted data')
    expect(prompt).toContain(`"failedJobs": [\n    "${fixtures.job}"\n  ]`)
    expect(prompt).toContain('Error: expected 2, got 3')
    expect(prompt).toContain('"branch": "main"')

    // The same run read again, also by a restarted host, starts nothing more.
    await triggers.poll(SAVED + 60_000 + CHECK_POLL_MS)
    service = newService()
    await new CheckTriggers(service, host).poll(SAVED + 60_000 + 2 * CHECK_POLL_MS)
    expect(runsOf(routine.id)).toHaveLength(1)

    // A new failed run on the branch starts another.
    listed.set('acme/app@main', [fixtures.failed(102, SAVED + 600_000), fixtures.failed(101, SAVED + 30_000)])
    await new CheckTriggers(service, host).poll(SAVED + 700_000)
    expect(runsOf(routine.id)).toHaveLength(2)
    expect(service.deliveries(routine.id).map((delivery) => delivery.outcome)).toEqual(['started', 'started'])
  })

  it('skips a run no runner took, once, without remembering it as handled', async () => {
    const routine = service.save(input(), undefined, SAVED)
    const triggers = new CheckTriggers(service, host)
    listed.set('acme/app@main', [fixtures.outage(201, SAVED + 30_000)])
    await triggers.poll(SAVED + 60_000)
    await triggers.poll(SAVED + 60_000 + CHECK_POLL_MS)
    expect(start).not.toHaveBeenCalled()
    expect(runsOf(routine.id)).toHaveLength(0)
    const deliveries = service.deliveries(routine.id)
    expect(deliveries.map((delivery) => delivery.outcome)).toEqual(['filtered'])
    expect(deliveries[0]!.detail).toContain('not a failure')
    expect(service.checksSeen(routine.id)?.runs).toEqual([])
    expect(runVerdict(fixtures.outage(201, SAVED), SAVED).kind).toBe('outage')
  })

  it('never starts a run for a failure that finished before it was saved', async () => {
    const routine = service.save(input(), undefined, SAVED)
    listed.set('acme/app@main', [fixtures.failed(301, SAVED - 60_000)])
    await new CheckTriggers(service, host).poll(SAVED + 60_000)
    expect(runsOf(routine.id)).toHaveLength(0)
    expect(service.checksSeen(routine.id)?.runs).toHaveLength(1)
  })
})

describe('how a "Check failed" routine reads', () => {
  it('watches the default branch and the person’s pull requests, and says so', async () => {
    const routine = service.save(input(rule({ myPullRequests: true })), undefined, SAVED)
    await new CheckTriggers(service, host).poll(SAVED + 60_000)
    expect(reads).toEqual(['acme/app@main', 'acme/app@fix/login'])
    expect(service.get(routine.id).checkStatus).toMatchObject({
      state: 'watching',
      watching: [
        { repo: 'acme/app', branch: 'main', host: 'github' },
        { repo: 'acme/app', branch: 'fix/login', host: 'github' },
      ],
    })
  })

  it('reads only the branches the rule names', async () => {
    service.save(input(rule({ targets: [{ repo: 'acme/app', branch: 'release' }] })), undefined, SAVED)
    await new CheckTriggers(service, host).poll(SAVED + 60_000)
    expect(reads).toEqual(['acme/app@release'])
  })

  it('reads a quiet branch less and less often', async () => {
    service.save(input(), undefined, SAVED)
    const triggers = new CheckTriggers(service, host)
    let now = SAVED
    const times: number[] = []
    for (let step = 0; step < 200; step++) {
      now += 30_000
      const before = reads.length
      await triggers.poll(now)
      if (reads.length > before) times.push(now)
    }
    const gaps = times.slice(1).map((at, index) => at - times[index]!)
    expect(gaps.slice(0, 3)).toEqual([CHECK_POLL_MS, CHECK_POLL_MS * 2, CHECK_POLL_MS * 4])
    expect(Math.max(...gaps)).toBe(CHECK_IDLE_MS)
    expect(gaps.every((gap, index) => index === 0 || gap >= gaps[index - 1]!)).toBe(true)
  })

  it('waits while the host is under pressure', async () => {
    const routine = service.save(input(), undefined, SAVED)
    busy = true
    await new CheckTriggers(service, host).poll(SAVED + 60_000)
    expect(reads).toEqual([])
    expect(service.get(routine.id).checkStatus?.state).toBe('host-busy')
  })

  it('backs off when the Git host rate-limits', async () => {
    const routine = service.save(input(), undefined, SAVED)
    const triggers = new CheckTriggers(service, host)
    failRead = new ForgeError('GitHub answered 429.', null, 429)
    await triggers.poll(SAVED + 60_000)
    expect(service.get(routine.id).checkStatus?.state).toBe('rate-limited')
    failRead = null
    await triggers.poll(SAVED + 60_000 + 10 * 60_000)
    expect(reads).toHaveLength(1)
    await triggers.poll(SAVED + 60_000 + 15 * 60_000)
    expect(reads).toHaveLength(2)
    expect(service.get(routine.id).checkStatus?.state).toBe('watching')
  })

  it('stops asking after a refused permission, says which, and asks again once saved', async () => {
    const routine = service.save(input(), undefined, SAVED)
    const triggers = new CheckTriggers(service, host)
    failRead = new ForgeError('GitLab refused: insufficient scope.', null, 403)
    repos = [{ root: '/code/app', repo: 'acme/app', host: 'gitlab' }]
    await triggers.poll(SAVED + 60_000)
    expect(service.get(routine.id).checkStatus).toMatchObject({
      state: 'missing-permission',
      problem: { kind: 'missing-permission', host: 'gitlab', what: 'checks' },
    })
    await triggers.poll(SAVED + 60_000 + CHECK_POLL_MS * 4)
    expect(reads).toHaveLength(1)
    service.save(input(), routine.id, SAVED + 600_000)
    failRead = null
    await triggers.poll(SAVED + 600_000 + 1000)
    expect(reads).toHaveLength(2)
    expect(service.get(routine.id).checkStatus?.state).toBe('watching')
    expect(CHECK_PERMISSION_MS).toBeGreaterThan(CHECK_IDLE_MS)
  })

  it('says when the project has no repository on a supported host', async () => {
    const routine = service.save(input(), undefined, SAVED)
    repos = []
    await new CheckTriggers(service, host).poll(SAVED + 60_000)
    expect(service.get(routine.id).checkStatus?.state).toBe('no-repository')
  })
})

describe('the "Check failed" rule', () => {
  it('fills its defaults, refuses odd branch names, and keeps older rules valid', () => {
    expect(ruleSchema.parse({ kind: 'checks' })).toEqual({ kind: 'checks', targets: [], myPullRequests: true })
    expect(
      ruleSchema.safeParse({ kind: 'checks', targets: [{ repo: 'acme/app', branch: 'release/2.0' }] }).success,
    ).toBe(true)
    expect(ruleSchema.safeParse({ kind: 'checks', targets: [{ repo: 'acme/app', branch: 'a b' }] }).success).toBe(false)
    expect(ruleSchema.safeParse({ kind: 'checks', targets: [{ repo: 'acme/app', branch: 'x..y' }] }).success).toBe(
      false,
    )
    expect(ruleSchema.parse({ kind: 'forge', event: 'issue-opened' })).toMatchObject({ kind: 'forge', labels: [] })
    expect(ruleSchema.parse({ kind: 'daily', time: '09:00' })).toEqual({ kind: 'daily', time: '09:00' })
    expect(routineSchema.parse({ ...input(), rule: { kind: 'checks' } }).rule).toMatchObject({ kind: 'checks' })
  })

  it('needs a project, and travels with the runs it handled to the host that takes it over', async () => {
    expect(() => service.save({ ...input(), projectId: 'no-project' }, undefined, SAVED)).toThrow('Check failed')
    const routine = service.save(input(), undefined, SAVED)
    listed.set('acme/app@main', [HOSTS.github.failed(101, SAVED + 30_000)])
    await new CheckTriggers(service, host).poll(SAVED + 60_000)
    const transfer = routineTransferSchema.parse(JSON.parse(JSON.stringify(service.transferable(routine.id))))
    expect(transfer.checksSeen?.runs).toEqual(['acme/app#101:1'])
    expect(service.get(routine.id)).not.toHaveProperty('checksSeen')
  })
})

describe('each host’s runs on a branch, read from its API', () => {
  const dirs: string[] = []
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    for (const entry of dirs.splice(0)) rmSync(entry, { recursive: true, force: true })
  })
  const checkout = (remote: string) => {
    const path = mkdtempSync(join(tmpdir(), 'ramu-check-runs-'))
    dirs.push(path)
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
    execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: path })
    return path
  }
  const json = (value: unknown) => new Response(JSON.stringify(value))

  it('reads Bitbucket Pipelines on the branch with the failed pipeline’s steps', async () => {
    const path = checkout('git@bitbucket.org:acme/app.git')
    vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
    const asked: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const at = url.replace('https://api.bitbucket.org/2.0/repositories/acme/app', '')
        asked.push(at)
        if (at.startsWith('/pipelines/?'))
          return json({
            values: [
              {
                uuid: '{p-2}',
                build_number: 13,
                state: { name: 'IN_PROGRESS' },
                target: { ref_name: 'main' },
                created_on: iso(SAVED),
              },
              {
                uuid: '{p-1}',
                build_number: 12,
                state: { name: 'COMPLETED', result: { name: 'FAILED' } },
                target: { ref_name: 'main', commit: { hash: 'abc' } },
                created_on: iso(SAVED - 60_000),
                completed_on: iso(SAVED),
              },
              { uuid: '{p-0}', build_number: 11, state: { name: 'COMPLETED' }, target: { ref_name: 'other' } },
            ],
          })
        if (at.startsWith('/pipelines/%7Bp-1%7D/steps/?'))
          return json({
            values: [
              {
                uuid: '{s-1}',
                name: 'Test',
                state: { name: 'COMPLETED', result: { name: 'FAILED' } },
                started_on: 'x',
              },
            ],
          })
        return new Response('', { status: 404 })
      }),
    )
    const runs = await bitbucketBranchCiRuns(path, 'main')
    expect(asked[0]).toContain('target.ref_name=main')
    expect(runs.map((run) => [run.id, run.status, run.conclusion])).toEqual([
      ['13', 'running', null],
      ['12', 'completed', 'failure'],
    ])
    expect(runs[1]!.url).toBe('https://bitbucket.org/acme/app/pipelines/results/12')
    expect(runVerdict(runs[1]!, SAVED)).toEqual({ kind: 'failed', jobs: ['Test'] })
  })

  it('reads Azure Pipelines builds of this repository’s branch with the failed build’s jobs', async () => {
    const path = checkout('https://dev.azure.com/acme/web/_git/site')
    vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/_apis/build/builds?'))
          return json({
            value: [
              {
                id: 9,
                status: 'completed',
                result: 'failed',
                repository: { name: 'site' },
                queueTime: iso(SAVED - 60_000),
                finishTime: iso(SAVED),
              },
              { id: 8, status: 'completed', result: 'failed', repository: { name: 'other-repo' } },
            ],
          })
        if (url.includes('/_apis/build/builds/9/timeline'))
          return json({
            records: [
              { type: 'Job', name: 'Build', state: 'completed', result: 'failed', startTime: iso(SAVED) },
              { type: 'Task', name: 'npm test', state: 'completed', result: 'failed' },
            ],
          })
        return new Response('', { status: 404 })
      }),
    )
    const runs = await azureBranchCiRuns(path, 'main')
    expect(runs.map((run) => run.id)).toEqual(['9'])
    expect(runVerdict(runs[0]!, SAVED)).toEqual({ kind: 'failed', jobs: ['Build'] })
  })
})
