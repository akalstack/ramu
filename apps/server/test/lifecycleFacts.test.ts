import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentEvent, AgentSessionInfo, RepositoryBinding, Task } from '@ramu/shared/types'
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

function service(cwd: string, events: AgentEvent[], check?: { command: string; ok: boolean }, baseRef?: string) {
  const session = { id: 's1', taskId: 't1', state: 'idle', parentId: null } as unknown as AgentSessionInfo
  return new LifecycleFactsService({
    workspace: { listBindings: () => [{ cwd, taskBranch: 'ramu/fix', baseRef } as RepositoryBinding] },
    agents: {
      list: () => [session],
      checkTrail: () => events,
      eventCount: () => events.length,
      goalOf: () => (check ? ({ check } as never) : null),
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
    // The goal's own check passing verifies it too; its failing never does.
    expect(await service(cwd, [], { command: 'pnpm check', ok: true }).observe({ id: 't1' }, session)).toEqual({
      verified: { checks: [] },
    })
    expect(
      await service(cwd, run('1', 'pnpm test'), { command: 'pnpm check', ok: false }).observe({ id: 't1' }, session),
    ).toEqual({})
  })

  it('counts work delivered only once its new commits are on the remote base branch, not its own pushed branch', async () => {
    const { cwd } = worktree()
    const session = [{ id: 's1', parentId: null } as unknown as AgentSessionInfo]
    const facts = service(cwd, [], undefined, 'main')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({})
    writeFileSync(join(cwd, 'b.txt'), 'b\n')
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-qm', 'fix')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({ undelivered: { commits: 1 } })
    // Pushing the thread's own branch is not delivering it: Deliver still has it to take.
    git(cwd, 'push', '-q', 'origin', 'HEAD:ramu/fix')
    git(cwd, 'fetch', '-q', 'origin')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({ undelivered: { commits: 1 } })
    git(cwd, 'push', '-q', 'origin', 'HEAD:main')
    git(cwd, 'fetch', '-q', 'origin')
    const head = git(cwd, 'rev-parse', 'HEAD').trim()
    expect(await facts.observe({ id: 't1' }, session)).toEqual({
      delivered: { via: 'pushed', commit: head.slice(0, 12), branch: 'main' },
    })
  })

  it('counts commits its base on the remote does not hold yet, as work Deliver would take', async () => {
    const { cwd } = worktree()
    const session = [{ id: 's1', parentId: null } as unknown as AgentSessionInfo]
    const facts = service(cwd, [], undefined, 'refs/remotes/origin/main')
    // No commits of its own: nothing to deliver, though its head is the base's own commit.
    expect(await facts.observe({ id: 't1' }, session)).toEqual({})
    writeFileSync(join(cwd, 'b.txt'), 'b\n')
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-qm', 'fix')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({ undelivered: { commits: 1 } })
    // Pushed to its own branch is still not on main.
    git(cwd, 'push', '-q', 'origin', 'HEAD:ramu/fix')
    git(cwd, 'fetch', '-q', 'origin')
    expect(await facts.observe({ id: 't1' }, session)).toMatchObject({ undelivered: { commits: 1 } })
    git(cwd, 'push', '-q', 'origin', 'HEAD:main')
    git(cwd, 'fetch', '-q', 'origin')
    expect(await facts.observe({ id: 't1' }, session)).not.toHaveProperty('undelivered')
  })

  it('counts commits its local base does not hold when the repository has no remote', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ramu-lifecycle-'))
    const repo = join(root, 'repo')
    execFileSync('git', ['init', '-q', '-b', 'main', repo])
    writeFileSync(join(repo, 'a.txt'), 'a\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', 'base')
    const cwd = join(root, 'wt')
    git(repo, 'worktree', 'add', '-q', '-b', 'ramu/fix', cwd)
    const session = [{ id: 's1', parentId: null } as unknown as AgentSessionInfo]
    const facts = service(cwd, [], undefined, 'refs/heads/main')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({})
    writeFileSync(join(cwd, 'b.txt'), 'b\n')
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-qm', 'fix')
    expect(await facts.observe({ id: 't1' }, session)).toEqual({ undelivered: { commits: 1 } })
    git(repo, 'merge', '-q', '--ff-only', 'ramu/fix')
    expect(await facts.observe({ id: 't1' }, session)).not.toHaveProperty('undelivered')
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
})
