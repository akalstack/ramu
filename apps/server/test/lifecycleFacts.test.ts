import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentEvent, AgentSessionInfo, ForgeStatus, RepositoryBinding, Task } from '@ramu/shared/types'
import { LifecycleFactsService } from '../src/background/lifecycleFacts'

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd, encoding: 'utf8' })

/** A repository with a bare remote and a worktree on its own branch, as a worktree thread has. */
function worktree() {
  const root = mkdtempSync(join(tmpdir(), 'ramu-lifecycle-'))
  const remote = join(root, 'remote.git')
  const repo = join(root, 'repo')
  execFileSync('git', ['init', '-q', '--bare', remote])
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  writeFileSync(join(repo, 'a.txt'), 'a\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'base')
  git(repo, 'remote', 'add', 'origin', remote)
  git(repo, 'push', '-q', 'origin', 'main')
  const cwd = join(root, 'wt')
  git(repo, 'worktree', 'add', '-q', '-b', 'ramu/fix', cwd)
  return { cwd, remote }
}

const run = (id: string, command: string, isError = false): AgentEvent[] => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', input: JSON.stringify({ command }) } as AgentEvent,
  { kind: 'tool-result', toolUseId: id, isError, summary: 'Tests 3 passed' } as AgentEvent,
]

const NO_PULL_REQUEST: ForgeStatus = { availability: 'ready', pullRequest: null }

function service(
  cwd: string,
  events: AgentEvent[],
  baseRef?: string,
  forge: () => ForgeStatus = () => NO_PULL_REQUEST,
) {
  const session = { id: 's1', taskId: 't1', state: 'idle', parentId: null } as unknown as AgentSessionInfo
  return new LifecycleFactsService({
    workspace: {
      listBindings: () => [{ cwd, taskBranch: 'ramu/fix', baseRef, repoId: 'r1' } as RepositoryBinding],
    },
    pullRequest: async () => forge(),
    agents: {
      list: () => [session],
      checkTrail: () => events,
      lastSeq: () => events.length,
    },
    changed: () => {},
  })
}

describe('LifecycleFactsService', () => {
  it('counts a thread verified only when every check’s newest run passed after the last change', async () => {
    const { cwd } = worktree()
    const session = [{ id: 's1', parentId: null } as unknown as AgentSessionInfo]
    expect(await service(cwd, run('1', 'pnpm test')).observe({ id: 't1' }, session)).toEqual({
      verified: { checks: [] },
    })
    expect(
      await service(cwd, [...run('1', 'pnpm test'), ...run('2', 'pnpm lint', true)]).observe({ id: 't1' }, session),
    ).toEqual({})
  })

  it('counts work delivered only once its new commits are on the remote base branch, not its own pushed branch', async () => {
    const { cwd } = worktree()
    const session = [{ id: 's1', parentId: null } as unknown as AgentSessionInfo]
    const facts = service(cwd, [], 'main')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({})
    writeFileSync(join(cwd, 'b.txt'), 'b\n')
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-qm', 'fix')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({ ahead: { repoId: 'r1', commits: 1 } })
    // Pushing the thread's own branch is not delivering it.
    git(cwd, 'push', '-q', 'origin', 'HEAD:ramu/fix')
    git(cwd, 'fetch', '-q', 'origin')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({ ahead: { repoId: 'r1', commits: 1 } })
    git(cwd, 'push', '-q', 'origin', 'HEAD:main')
    git(cwd, 'fetch', '-q', 'origin')
    const head = git(cwd, 'rev-parse', 'HEAD').trim()
    expect(await facts.observe({ id: 't1' }, session)).toEqual({
      delivered: { via: 'pushed', commit: head.slice(0, 12), branch: 'main' },
    })
  })

  it('offers a pull request only where the service can open one and none covers the commits', async () => {
    const { cwd } = worktree()
    writeFileSync(join(cwd, 'b.txt'), 'b\n')
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-qm', 'fix')
    const head = git(cwd, 'rev-parse', 'HEAD').trim()
    const session = [{ id: 's1', parentId: null } as unknown as AgentSessionInfo]
    const pullRequest = { url: 'https://example.test/pr/4', number: 4 }
    const observe = (forge: unknown) =>
      service(cwd, [], 'main', () => forge as ForgeStatus).observe({ id: 't1' }, session)

    expect(await observe({ availability: 'no-remote', pullRequest: null })).toEqual({})
    expect(await observe({ availability: 'signed-out', pullRequest: null })).toEqual({})
    expect(await observe({ availability: 'ready', pullRequest: { ...pullRequest, state: 'open' } })).toEqual({
      delivered: { via: 'pull-request', ...pullRequest },
    })
    // A squash merge leaves the commit off the base, but the pull request already took it.
    expect(
      await observe({ availability: 'ready', pullRequest: { ...pullRequest, state: 'merged', headCommit: head } }),
    ).toEqual({})
    expect(
      await observe({ availability: 'ready', pullRequest: { ...pullRequest, state: 'merged', headCommit: 'older' } }),
    ).toEqual({ ahead: { repoId: 'r1', commits: 1, afterMerged: 4 } })
  })

  it('never lists a thread at rest again with the checks verdict of the turn before', async () => {
    const { cwd } = worktree()
    const events = run('1', 'pnpm test')
    const facts = service(cwd, events)
    const settled = () => new Promise((resolve) => setTimeout(resolve, 500))
    const tasks = [{ id: 't1' }] as Task[]
    facts.refresh(tasks)
    await settled()
    expect(facts.read('t1')).toEqual({ verified: { checks: [] } })
    // The next turn failed a check: the list that sees it rest already says so.
    events.push(...run('2', 'pnpm lint', true))
    facts.refresh(tasks)
    expect(facts.read('t1')).toEqual({})
    await settled()
    expect(facts.read('t1')).toEqual({})
  })

  it('answers other work between threads while it looks at many', async () => {
    let reads = 0
    const facts = new LifecycleFactsService({
      workspace: { listBindings: () => [] },
      pullRequest: async () => NO_PULL_REQUEST,
      agents: {
        list: (taskId) => [{ id: taskId, taskId, state: 'idle', parentId: null } as unknown as AgentSessionInfo],
        checkTrail: () => (reads++, []),
        lastSeq: () => 1,
      },
      changed: () => {},
    })
    facts.refresh(Array.from({ length: 50 }, (_, index) => ({ id: `t${index}` }) as Task))
    await new Promise((resolve) => setImmediate(resolve))
    await new Promise((resolve) => setImmediate(resolve))
    expect(reads).toBeLessThan(5)
    await expect.poll(() => reads).toBe(50)
  })
})
