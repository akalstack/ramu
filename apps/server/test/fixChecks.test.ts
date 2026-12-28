import { beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestSummary } from '@ramu/shared/types'
import { PullRequestWork } from '../src/background/pullRequestWork'
import { fixChecks } from '../src/ipc/fixChecks'

const place = vi.hoisted(() => ({ folder: null as string | null }))
vi.mock('../src/workspace/forge', () => ({ pullRequestFeedback: async () => 'CI failed: the end of its log' }))
vi.mock('../src/workspace/forge/mergeBase', () => ({ folderOf: async () => place.folder }))
vi.mock('../src/workspace/git', () => ({ currentBranch: async () => 'main', abortOperation: vi.fn() }))

const url = 'https://github.com/o/r/pull/7'
const pr = {
  number: 7,
  title: 'Fix',
  url,
  headBranch: 'fix',
  baseBranch: 'main',
  headCommit: 'a',
} as PullRequestSummary
const enqueue = vi.fn()
let linked: string[], session: { id: string; state: string }, fixWork: PullRequestWork

const run = (fetchRef: string | null = 'refs/pull/7/head') => {
  const state = new Map<string, unknown>()
  const workspace = {
    findTask: (id: string) => (id === 'linked' ? { id, title: 'Login' } : undefined),
    hasTask: () => false,
    listTasks: () => [],
    listBindings: () => [],
    getRepository: () => ({ projectId: 'project' }),
    getAppState: (key: string, fallback: unknown) => state.get(key) ?? fallback,
    setAppState: (key: string, value: unknown) => state.set(key, value),
  }
  const agents = { list: () => [session], queued: () => [], enqueueBackground: enqueue }
  fixWork = new PullRequestWork(workspace as never, agents as never, Date.now, 'fix')
  const ctx = { workspace, agents, fixWork, pullRequestIndex: { threadsFor: () => linked, linksOf: () => [] } } as never
  return fixChecks(ctx, { taskId: 'viewer', repoId: 'repo', cwd: '/repo', pr, fetchRef })
}
beforeEach(() => {
  enqueue.mockReset()
  linked = []
  place.folder = null
  session = { id: 's', state: 'running' }
})

it('gives the failing checks and their log to the thread on the pull request, which then counts as at work', async () => {
  linked = ['linked']
  place.folder = '/worktrees/fix'
  expect(await run()).toMatchObject({ where: 'thread', taskId: 'linked', title: 'Login' })
  const [to, text, checkout] = enqueue.mock.calls[0]!
  expect(to).toBe('s')
  expect(text).toContain('the end of its log')
  expect(text).toContain('do not ask for it again')
  expect(checkout).toEqual({ cwd: '/worktrees/fix', branch: 'fix' })
  expect(fixWork.of(url, pr)).toEqual({ taskId: 'linked', title: 'Login' })
  // A new commit ends what it was asked about.
  expect(fixWork.of(url, { headCommit: 'b' })).toBeNull()
})

it('comes back for a new thread on the branch when nobody is on it', async () => {
  const outcome = (await run()) as { start: { checkout: object; prompt: string } }
  expect(outcome.start.checkout).toEqual({ repoId: 'repo', branch: 'fix' })
  expect(outcome.start.prompt).toContain('git push origin HEAD:fix')
  expect(enqueue).not.toHaveBeenCalled()
})

it('never takes a branch away from the folder that has it', async () => {
  place.folder = '/elsewhere'
  expect(await run()).toMatchObject({ start: { checkout: { branch: 'pr/7', fetchRef: 'refs/pull/7/head' } } })
  await expect(run(null)).rejects.toThrow('checked out in /elsewhere')
})
