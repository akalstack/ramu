import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project, Task, WorktreeWorkspace } from '@ramu/shared/types'
import { NO_PROJECT } from '@ramu/shared/types'
import type { TouchedProjects } from '@ramu/shared/chat/touchedProjects'
import { filterComboboxOptions } from '../src/components/combobox-options'

const stores = new Map<string, Map<string, string>>()
const storeOf = (host: string) => {
  let map = stores.get(host)
  if (!map) stores.set(host, (map = new Map()))
  return map
}
vi.mock('../src/hostStorage', () => ({
  hostStorageFor: (host: string) => {
    const map = storeOf(host)
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    }
  },
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...parts: unknown[]) => parts }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}) }))

const {
  chatPickerOptions,
  fileTabContextLabel,
  getSavedPanelTarget,
  isDifferentTabSource,
  resolveChatTarget,
  setSavedPanelTarget,
  terminalTargetTitle,
} = await import('../src/workspace/panelTarget')

const project = (id: string, name: string): Project => ({
  id,
  name,
  root: null,
  createdAt: 1,
})

const task = (overrides: Partial<Task> & Pick<Task, 'id' | 'projectId' | 'title'>): Task => ({
  status: 'idle',
  mode: 'current',
  workspaceId: null,
  pinnedAt: null,
  createdAt: 1,
  lastActiveAt: 1,
  ...overrides,
})

const workspace = (id: string, projectId: string, name: string): WorktreeWorkspace => ({
  id,
  projectId,
  name,
  createdAt: 1,
})

beforeEach(() => {
  stores.clear()
})

describe('chat project picker ordering and search', () => {
  const projects = [
    project(NO_PROJECT, 'No project'),
    project('p-alpha', 'Alpha'),
    project('p-beta', 'Beta'),
    project('p-gamma', 'Gamma'),
    project('p-delta', 'Delta'),
  ]
  const workspaces = [workspace('ws-1', 'p-beta', 'feat-login'), workspace('ws-2', 'p-alpha', 'fix-bug')]
  const tasks = [
    task({ id: 'chat-1', projectId: NO_PROJECT, title: 'Chat' }),
    task({
      id: 't-old',
      projectId: 'p-alpha',
      title: 'Fix bug',
      workspaceId: 'ws-2',
      status: 'idle',
      doneAt: 10,
      lastActiveAt: 10,
    }),
    task({
      id: 't-new',
      projectId: 'p-beta',
      title: 'Login flow',
      workspaceId: 'ws-1',
      status: 'running',
      lastActiveAt: 50,
    }),
    task({
      id: 't-gone',
      projectId: 'p-beta',
      title: 'Removed worktree',
      workspaceId: 'ws-deleted',
      status: 'idle',
      doneAt: 40,
      lastActiveAt: 40,
    }),
    task({
      id: 't-arch',
      projectId: 'p-gamma',
      title: 'Archived thread',
      workspaceId: 'ws-arch',
      status: 'archived',
      lastActiveAt: 99,
    }),
  ]
  const touched: TouchedProjects = {
    threads: [
      { taskId: 't-old', checkouts: [{ repoId: 'r-a', repoName: 'alpha', branch: 'fix/bug' }] },
      { taskId: 't-new', checkouts: [{ repoId: 'r-b', repoName: 'beta', branch: 'feat/login' }] },
      { taskId: 't-gone', checkouts: [{ repoId: 'r-b', repoName: 'beta', branch: 'old' }] },
      { taskId: 't-arch', checkouts: [{ repoId: 'r-g', repoName: 'gamma', branch: 'arch' }] },
    ],
    gone: [],
    remote: [],
  }

  it('orders This chat, then touched projects latest-first with live worktrees, then other host projects', () => {
    const options = chatPickerOptions({ chatId: 'chat-1', projects, tasks, touched, workspaces })
    expect(options.map((o) => `${o.kind}:${o.value}`)).toEqual([
      'chat:chat-1',
      'project:project:p-beta',
      'worktree:t-new',
      'project:project:p-alpha',
      'worktree:t-old',
      'project:project:p-delta',
      'project:project:p-gamma',
    ])
    const running = options.find((o) => o.value === 't-new')!
    expect(running.kind === 'worktree' && running.running).toBe(true)
    expect(running.kind === 'worktree' && running.branch).toBe('feat/login')
    const done = options.find((o) => o.value === 't-old')!
    expect(done.kind === 'worktree' && done.running).toBe(false)
  })

  it('excludes NO_PROJECT and falls back to This chat if a saved target is missing', () => {
    const options = chatPickerOptions({ chatId: 'chat-1', projects, tasks, touched, workspaces })
    expect(options.some((o) => o.kind === 'project' && o.projectId === NO_PROJECT)).toBe(false)
    expect(resolveChatTarget(options, 'project:missing').kind).toBe('chat')
    expect(resolveChatTarget(options, 't-new').value).toBe('t-new')
  })

  it('keeps the selected target per chat and per host', () => {
    setSavedPanelTarget('host-a', 'chat-1', 'project:p-beta')
    setSavedPanelTarget('host-a', 'chat-2', 't-old')
    setSavedPanelTarget('host-b', 'chat-1', 'project:p-gamma')
    expect(getSavedPanelTarget('host-a', 'chat-1')).toBe('project:p-beta')
    expect(getSavedPanelTarget('host-a', 'chat-2')).toBe('t-old')
    expect(getSavedPanelTarget('host-b', 'chat-1')).toBe('project:p-gamma')
    // Choosing This chat clears the saved override.
    setSavedPanelTarget('host-a', 'chat-1', 'chat-1')
    expect(getSavedPanelTarget('host-a', 'chat-1')).toBeNull()
  })

  it('filters picker options by project, thread title, and branch name', () => {
    const options = chatPickerOptions({ chatId: 'chat-1', projects, tasks, touched, workspaces })
    const combobox = options.map((o) => ({
      value: o.value,
      label: o.label,
      detail: o.kind === 'worktree' ? (o.branch ?? undefined) : undefined,
      keywords: o.kind === 'worktree' ? `${o.projectName} ${o.branch ?? ''}` : undefined,
    }))
    expect(filterComboboxOptions(combobox, 'feat/login').groups[0]!.options.map((o) => o.value)).toEqual(['t-new'])
    expect(filterComboboxOptions(combobox, 'fix bug').groups[0]!.options.map((o) => o.value)).toEqual(['t-old'])
    expect(filterComboboxOptions(combobox, 'delta').groups[0]!.options.map((o) => o.value)).toEqual(['project:p-delta'])
  })
})

describe('file tab labels, tooltips and terminal titles', () => {
  const ws = {
    projects: [project('p-a', 'Alpha'), project('p-b', 'Beta')],
    tasks: [task({ id: 't-1', projectId: 'p-a', title: 'Login flow' })],
    workspaces: [workspace('ws-1', 'p-a', 'login-wt')],
  }

  it('labels tabs from another project or worktree and detects clashes across checkouts', () => {
    const fromAlpha = { kind: 'file' as const, id: '1', repoId: 'r1', path: 'src/index.ts', taskId: 'project:p-a' }
    const fromBeta = { kind: 'file' as const, id: '2', repoId: 'r2', path: 'src/index.ts', taskId: 'project:p-b' }
    const fromThread = { kind: 'file' as const, id: '3', repoId: 'r1', path: 'src/index.ts', taskId: 't-1' }
    const own = { kind: 'file' as const, id: '4', repoId: 'general', path: 'src/index.ts' }

    expect(fileTabContextLabel(ws, fromAlpha, 'chat-1')).toBe('Alpha')
    expect(fileTabContextLabel(ws, fromThread, 'chat-1')).toBe('Alpha · Login flow')
    expect(fileTabContextLabel(ws, own, 'chat-1')).toBeNull()
    expect(isDifferentTabSource(fromAlpha, fromBeta, 'chat-1')).toBe(true)
    expect(isDifferentTabSource(fromAlpha, own, 'chat-1')).toBe(true)
    expect(isDifferentTabSource(fromAlpha, { ...fromAlpha, id: '5' }, 'chat-1')).toBe(false)
  })

  it('names the project and branch for terminals opened from a chat picker', () => {
    expect(terminalTargetTitle({ kind: 'chat', value: 'c', contextId: 'c', label: 'This chat' })).toBeUndefined()
    expect(
      terminalTargetTitle({
        kind: 'project',
        value: 'project:p-a',
        contextId: 'project:p-a',
        projectId: 'p-a',
        label: 'Alpha',
        group: 'recent',
      }),
    ).toBe('Alpha')
    expect(
      terminalTargetTitle({
        kind: 'worktree',
        value: 't-1',
        contextId: 't-1',
        projectId: 'p-a',
        projectName: 'Alpha',
        threadId: 't-1',
        label: 'Login flow',
        branch: 'feat/login',
        running: true,
        group: 'recent',
      }),
    ).toBe('Alpha · feat/login')
  })
})
