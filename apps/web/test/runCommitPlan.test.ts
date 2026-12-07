import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStatus } from '@ramu/shared/types'
import type { WorkspaceApi } from '../src/workspace/workspace'
import type { CommitPlan } from '../src/git/CommitDialog'

const state = vi.hoisted(() => ({
  report: vi.fn(),
  openPr: vi.fn(),
  sync: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\d)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/git/CommitDialog', () => ({ applyCommitScope: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../src/git/syncRepositories', () => ({ syncRepositories: state.sync }))
vi.mock('../src/git/CreatePullRequestHost', () => ({ openCreatePullRequest: state.openPr }))
vi.mock('../src/git/reportGitJob', () => ({ reportGitJob: state.report }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: state.notify }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
import { runCommitPlan } from '../src/git/commitShortcut'

const status = { branch: 'feature', remote: true, entries: [{ path: 'a.ts', staged: null, unstaged: 'modified' }] }
const ws = { dirty: {}, setSidebar: vi.fn() } as unknown as WorkspaceApi
const plan = (action: CommitPlan['action'], extra: Partial<CommitPlan> = {}): CommitPlan => ({
  paths: ['a.ts'],
  action,
  branch: { expectedBranch: 'feature' },
  message: 'Fix the thing',
  pullRequest: false,
  ...extra,
})

beforeEach(() => {
  for (const fn of Object.values(state)) fn.mockReset()
  // The commit announces itself on the window so git views refresh.
  vi.stubGlobal('window', new EventTarget())
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('commits without pushing when the plan only commits, and says so', async () => {
  const invoke = vi.fn().mockResolvedValue(undefined)
  await runCommitPlan(ws, 'task', { repoId: 'repo', repoName: 'Repo' }, status as GitStatus, plan('commit'), invoke)
  expect(invoke.mock.calls.map(([method]) => method)).toEqual(['git.commit'])
  const [work, options] = state.report.mock.calls[0]!
  expect(options.success(await work)).toBe('Committed “Fix the thing”')
})

it('pushes to the branch and opens the pull request dialog when asked', async () => {
  const invoke = vi.fn().mockResolvedValue(undefined)
  await runCommitPlan(
    ws,
    'task',
    { repoId: 'repo', repoName: 'Repo' },
    status as GitStatus,
    plan('push', { pullRequest: true }),
    invoke,
  )
  expect(invoke).toHaveBeenCalledWith('git.push', 'task', 'repo', 'feature')
  expect(state.openPr).toHaveBeenCalledWith('task', 'repo')
  const [work, options] = state.report.mock.calls[0]!
  expect(options.success(await work)).toBe('Pushed “Fix the thing” to feature')
})

it('refuses a new branch while files are unsaved, without committing', async () => {
  const invoke = vi.fn()
  const dirty = { ...ws, dirty: { 'a.ts': true } } as unknown as WorkspaceApi
  await runCommitPlan(
    dirty,
    'task',
    { repoId: 'repo', repoName: 'Repo' },
    status as GitStatus,
    plan('push', { branch: { expectedBranch: 'feature', autoBranch: true } }),
    invoke,
  )
  expect(invoke).not.toHaveBeenCalled()
  expect(state.notify).toHaveBeenCalledOnce()
})
