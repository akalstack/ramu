import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PullRequestSummary } from '@ramu/shared/types'
import { PullRequestWork } from '../src/background/pullRequestWork'
import { KeyedLock } from '../src/ipc/keyedLock'
import { resolveConflicts } from '../src/ipc/resolveConflicts'

const URL_HERE = 'https://github.com/o/r/pull/501'
const pr = {
  number: 501,
  title: 'Cursors',
  url: URL_HERE,
  state: 'open',
  baseBranch: 'main',
  headBranch: 'feature',
  headCommit: 'head',
  fork: false,
  mergeable: 'conflicts',
} as PullRequestSummary

let root: string, remote: string, cwd: string, scratch: string
const run = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).trim()
const commit = (dir: string, name: string, text: string, message: string) => {
  writeFileSync(join(dir, name), text)
  run(dir, 'add', name)
  run(dir, 'commit', '-qm', message)
}
const tip = (branch: string) => run(remote, 'rev-parse', branch)
const merged = () => run(remote, 'log', '--format=%s', 'feature').includes('Main moves')

interface Thread {
  id: string
  title?: string
  status?: string
  state?: string
  folder?: string
  mode?: 'current' | 'worktree'
}
let threads: Thread[], linked: string[], writers: Set<string>
const enqueue = vi.fn()
const state = new Map<string, unknown>()

const context = () => {
  const bindings = (id: string) => {
    const thread = threads.find((entry) => entry.id === id)
    return [{ repoId: 'repo', cwd: thread?.folder ?? cwd, mode: thread?.mode ?? 'current' }]
  }
  const workspace = {
    findTask: (id: string) => threads.find((entry) => entry.id === id),
    hasTask: (id: string) => threads.some((entry) => entry.id === id),
    listTasks: () => threads,
    listBindings: bindings,
    getRepository: () => ({ root: cwd, projectId: 'project' }),
    scratchpads: { ensure: (id: string) => (mkdirSync(join(scratch, id), { recursive: true }), join(scratch, id)) },
    getAppState: (key: string, fallback: unknown) => state.get(key) ?? fallback,
    setAppState: (key: string, value: unknown) => state.set(key, value),
  }
  const agents = {
    list: (id: string) => [{ id: `session-${id}`, state: threads.find((entry) => entry.id === id)?.state ?? 'idle' }],
    queued: () => [],
    activeWriter: ([folder]: string[]) => (writers.has(folder!) ? {} : null),
    enqueueBackground: enqueue,
  }
  return {
    workspace,
    agents,
    lock: new KeyedLock(),
    watchers: { git: { invalidate: vi.fn(async () => {}) } },
    pullRequestIndex: { threadsFor: () => linked, linksOf: () => [{ url: URL_HERE }] },
    conflictWork: new PullRequestWork(workspace as never, agents as never),
  } as never
}
const resolve = (taskId = 'viewer') =>
  resolveConflicts(context(), { taskId, repoId: 'repo', cwd, pr, fetchRef: 'refs/pull/501/head' })
const told = () => {
  const [session, text, checkout] = enqueue.mock.calls[0]!
  return { session, text: text as string, checkout: checkout as { cwd: string; branch: string } }
}

beforeEach(() => {
  enqueue.mockReset()
  state.clear()
  threads = []
  linked = []
  writers = new Set()
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-conflicts-')))
  remote = join(root, 'remote.git')
  cwd = join(root, 'checkout')
  scratch = join(root, 'scratch')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote])
  execFileSync('git', ['clone', '-q', remote, cwd], { stdio: 'ignore' })
  run(cwd, 'checkout', '-q', '-b', 'main')
  run(cwd, 'config', 'user.name', 't')
  run(cwd, 'config', 'user.email', 't@t')
  commit(cwd, 'app.txt', 'app\n', 'base')
  run(cwd, 'checkout', '-q', '-b', 'feature')
  commit(cwd, 'app.txt', 'mine\n', 'Mine')
  run(cwd, 'push', '-q', 'origin', 'main', 'feature')
  run(cwd, 'checkout', '-q', 'main')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Main gains a commit, which conflicts with the branch when it changes the same line. */
const mainMoves = (conflicting: boolean) => {
  commit(cwd, conflicting ? 'app.txt' : 'other.txt', 'theirs\n', 'Main moves')
  run(cwd, 'push', '-q', 'origin', 'main')
}
const elsewhere = () => {
  const folder = join(root, 'branch-folder')
  run(cwd, 'worktree', 'add', '-q', folder, 'feature')
  return folder
}

describe('a branch nobody has checked out', () => {
  it('merges and pushes apart, leaving the thread’s folder on its own branch and nothing behind', async () => {
    mainMoves(false)
    threads = [{ id: 'linked' }]
    linked = ['linked']
    expect(await resolve()).toEqual({ where: 'checkout', taskId: null, conflicts: 0, pushed: true })
    expect(merged()).toBe(true)
    expect(run(cwd, 'branch', '--show-current')).toBe('main')
    expect(run(cwd, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(run(cwd, 'branch', '--list', 'pr-*')).toBe('')
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('gives real conflicts to the linked thread, busy or not, with the folder and the files', async () => {
    mainMoves(true)
    threads = [{ id: 'linked', title: 'Lists', state: 'running' }]
    linked = ['linked']
    writers.add(cwd)
    const before = tip('feature')
    expect(await resolve()).toEqual({
      where: 'thread',
      taskId: 'linked',
      title: 'Lists',
      conflicts: 1,
      pushed: false,
    })
    const { session, text, checkout } = told()
    expect(session).toBe('session-linked')
    expect(checkout).toEqual({ cwd: join(scratch, 'linked', 'pr-501-conflicts'), branch: 'pr-501-conflicts' })
    expect(text).toContain('- app.txt')
    expect(text).toContain(checkout.cwd)
    expect(text).toContain('git push origin HEAD:feature')
    // The merge waits there for the agent; nothing was pushed and the thread's own folder did not move.
    expect(readFileSync(join(checkout.cwd, 'app.txt'), 'utf8')).toContain('<<<<<<<')
    expect(tip('feature')).toBe(before)
    expect(run(cwd, 'branch', '--show-current')).toBe('main')
    expect(run(cwd, 'status', '--porcelain')).toBe('')
  })

  it('hands them to a new thread on the branch when none is linked', async () => {
    mainMoves(true)
    const outcome = await resolve()
    expect(outcome).toMatchObject({
      start: { projectId: 'project', files: 1, checkout: { repoId: 'repo', branch: 'feature' } },
    })
    expect('start' in outcome && outcome.start.prompt).toContain('git merge origin/main')
    expect(run(cwd, 'worktree', 'list').split('\n')).toHaveLength(1)
  })
})

describe('a branch checked out in another worktree', () => {
  it('merges there and pushes, whichever branch the linked thread is on', async () => {
    const folder = elsewhere()
    mainMoves(false)
    threads = [{ id: 'linked' }]
    linked = ['linked']
    expect(await resolve()).toMatchObject({ where: 'checkout', pushed: true })
    expect(merged()).toBe(true)
    expect(existsSync(join(folder, 'other.txt'))).toBe(true)
  })

  it('leaves real conflicts there for the linked thread', async () => {
    const folder = elsewhere()
    mainMoves(true)
    threads = [{ id: 'linked' }]
    linked = ['linked']
    expect(await resolve()).toMatchObject({ where: 'thread', taskId: 'linked', conflicts: 1 })
    expect(told().checkout).toEqual({ cwd: folder, branch: 'feature' })
    expect(told().text).not.toContain('worktree remove')
  })

  it.each(['has uncommitted changes', 'an agent is at work in it'])(
    'does not touch it while it %s, and asks the thread to merge there',
    async (why) => {
      const folder = elsewhere()
      mainMoves(true)
      threads = [{ id: 'owner', folder, mode: 'worktree' }]
      if (why === 'an agent is at work in it') writers.add(folder)
      else writeFileSync(join(folder, 'draft.txt'), 'draft\n')
      const head = run(folder, 'rev-parse', 'HEAD')
      expect(await resolve()).toMatchObject({ where: 'thread', taskId: 'owner', conflicts: 0 })
      expect(told().checkout).toEqual({ cwd: folder, branch: 'feature' })
      expect(told().text).toContain('git merge origin/main')
      expect(run(folder, 'rev-parse', 'HEAD')).toBe(head)
      expect(existsSync(join(folder, '.git'))).toBe(true)
    },
  )

  it('puts a folder with no thread back as it was, and starts the new thread under another branch name', async () => {
    const folder = elsewhere()
    mainMoves(true)
    const head = run(folder, 'rev-parse', 'HEAD')
    expect(await resolve()).toMatchObject({
      start: { checkout: { branch: 'pr/501', fetchRef: 'refs/pull/501/head' } },
    })
    expect(run(folder, 'status', '--porcelain')).toBe('')
    expect(run(folder, 'rev-parse', 'HEAD')).toBe(head)
  })

  it('merges apart while a folder with no thread has uncommitted changes', async () => {
    const folder = elsewhere()
    mainMoves(false)
    writeFileSync(join(folder, 'draft.txt'), 'draft\n')
    expect(await resolve()).toMatchObject({ where: 'checkout', pushed: true })
    expect(merged()).toBe(true)
    expect(existsSync(join(folder, 'other.txt'))).toBe(false)
  })
})

it('skips archived threads and one that only reviews the pull request', async () => {
  mainMoves(true)
  threads = [{ id: 'old', status: 'archived' }]
  linked = ['old']
  expect(await resolve()).toHaveProperty('start')
})

describe('who is resolving them', () => {
  const work = (session: { state: string; queued?: boolean }, now = () => 0) => {
    const task = { id: 'linked', title: 'Lists', status: 'active' }
    return new PullRequestWork(
      {
        findTask: () => task,
        getAppState: (key: string, fallback: unknown) => state.get(key) ?? fallback,
        setAppState: (key: string, value: unknown) => state.set(key, value),
      } as never,
      {
        list: () => [{ id: 's', state: session.state }],
        queued: () => (session.queued ? [{ about: 'conflicts:feature' }] : []),
      } as never,
      now,
    )
  }
  it('names the thread while it works or has the message waiting, and nobody once it is done or the branch moved', () => {
    let now = 0
    work({ state: 'idle' }).began('linked', pr)
    now = 60_000
    const clock = () => now
    expect(work({ state: 'running' }, clock).of(URL_HERE, pr)).toEqual({ taskId: 'linked', title: 'Lists' })
    expect(work({ state: 'idle', queued: true }, clock).of(URL_HERE, pr)).toMatchObject({ taskId: 'linked' })
    expect(work({ state: 'idle' }, clock).of(URL_HERE, pr)).toBeNull()
    expect(work({ state: 'running' }, clock).of(URL_HERE, { headCommit: 'newer' })).toBeNull()
  })

  it('is handled while the thread works or has it queued, not once it asks the person or stops', () => {
    let now = 0
    const changed = vi.fn()
    const handing = work({ state: 'idle' })
    handing.changed = changed
    handing.began('linked', pr)
    expect(changed).toHaveBeenCalledWith('linked')
    now = 60_000
    const clock = () => now
    const handled = (session: { state: string; queued?: boolean }) => {
      const at = work(session, clock)
      expect(at.handledBy('linked')).toEqual(at.handles(URL_HERE, pr) ? [URL_HERE] : [])
      expect(at.handledBy('another')).toEqual([])
      return at.handles(URL_HERE, pr)
    }
    expect(handled({ state: 'running' })).toBe(true)
    expect(handled({ state: 'idle', queued: true })).toBe(true)
    expect(handled({ state: 'needs-input' })).toBe(false)
    expect(handled({ state: 'idle' })).toBe(false)
  })
})
