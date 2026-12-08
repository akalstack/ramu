import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ tasks: [] as unknown[], changes: 0 }))
vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), invokeOn: vi.fn(), invokerFor: () => vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: state.tasks, bindings: { t1: [{ repoId: 'r1' }] }, setSidebar: vi.fn() }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/git/useGitChangeCount', () => ({ useGitChangeCount: () => state.changes }))
vi.mock('../src/git/gitBusy', () => ({ useAnyGitBusy: () => false }))
vi.mock('../src/git/usePullRequestSupport', () => ({ useAnyPullRequestSupport: () => true }))
vi.mock('../src/git/commitShortcut', () => ({ commitAndPush: vi.fn() }))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: vi.fn() }))
vi.mock('../src/commands', () => ({ formatKeys: () => '⌥⌘P' }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/navigation/openThread', () => ({ openThread: vi.fn() }))
vi.mock('../src/sidebar/projects/threadUndo', () => ({ offerThreadUndo: vi.fn() }))
vi.mock('../src/Menu', () => ({
  Menu: ({ items, label }: { items: { key: string }[]; label: string }) =>
    createElement('span', { 'data-menu': label }, items.map((item) => item.key).join(',')),
}))

const { CommitPushButton } = await import('../src/git/CommitPushButton')
const { ThreadProgress } = await import('../src/workspace/ThreadProgress')

const thread = (more: Partial<Task> = {}) =>
  ({
    id: 't1',
    projectId: 'p1',
    title: 'Fix the header',
    status: 'idle',
    executionState: 'idle',
    branch: 'ramu/fix-the-header',
    lifecycle: { state: 'running', outcome: 'finished', undelivered: { commits: 2 } },
    ...more,
  }) as unknown as Task

const header = () => renderToStaticMarkup(createElement(CommitPushButton, { taskId: 't1' }))
const progress = () =>
  renderToStaticMarkup(createElement(ThreadProgress, { task: state.tasks[0] as Task, readOnly: false }))

beforeEach(() => {
  state.tasks = [thread()]
  state.changes = 0
})

it('makes Deliver the header’s main action while the branch has commits to deliver, with Commit & Push in its menu', () => {
  state.changes = 3
  const html = header()
  expect(html).toContain('data-git-action="deliver"')
  expect(html).toContain('>Deliver<')
  expect(html).toMatch(/data-menu="Commit actions">push,pull-request</)
  // The progress area beside the title does not offer it a second time.
  expect(progress()).not.toContain('>Deliver<')
})

it('shows Deliver alone when everything is committed', () => {
  const html = header()
  expect(html).toContain('data-git-action="deliver"')
  expect(html).not.toContain('data-menu')
})

it('goes back to Commit & Push once the thread is in line, and shows its place there', () => {
  state.changes = 1
  state.tasks = [
    thread({
      delivery: { position: 2, state: 'queued' },
      lifecycle: { state: 'waiting', waiting: { on: 'delivery', position: 2 }, undelivered: { commits: 2 } } as never,
    }),
  ]
  expect(header()).toContain('data-git-action="commit-push"')
  expect(header()).not.toContain('>Deliver<')
  expect(progress()).toContain('In line to deliver · ')
})

it('shows where it landed, and hides Deliver, once it is on main', () => {
  state.tasks = [
    thread({
      lifecycle: { state: 'delivered', delivered: { via: 'merged', commit: 'abc1234def', branch: 'main' } } as never,
    }),
  ]
  expect(header()).toBe('')
  expect(progress()).toContain('Landed on main as abc1234')
})

it('offers nothing to deliver while nothing is committed', () => {
  state.tasks = [thread({ lifecycle: { state: 'running', outcome: 'finished' } as never })]
  expect(header()).toBe('')
})
