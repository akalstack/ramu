import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project, Task, WorktreeWorkspace } from '@ramu/shared/types'
import { NO_PROJECT } from '@ramu/shared/types'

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

const { folderCtx } = await import('@ramu/shared/workspace/folderContext')
const { repositoryGroups } = await import('@ramu/shared/workspace/repositoryGroups')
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
  const options = chatPickerOptions('chat-1', repositoryGroups('chat-1', [], projects, undefined))

  it('offers This chat, then every project on the host by name', () => {
    expect(options.map((o) => `${o.kind}:${o.value}`)).toEqual([
      'chat:chat-1',
      'project:project:p-alpha',
      'project:project:p-beta',
      'project:project:p-delta',
      'project:project:p-gamma',
    ])
  })

  it('falls back to This chat when the saved target is gone, a thread picked in an earlier version included', () => {
    expect(resolveChatTarget(options, 'project:missing').kind).toBe('chat')
    expect(resolveChatTarget(options, 't-new').kind).toBe('chat')
    expect(resolveChatTarget(options, 'project:p-beta').value).toBe('project:p-beta')
  })

  it('heads its Context, plain folders included, and opens on the repository used last until one is chosen', () => {
    const ctx = folderCtx('chat-1', '/home/me/notes')
    const groups = repositoryGroups('chat-1', [], projects, {
      items: [
        { kind: 'repository', id: 'p-gamma' },
        { kind: 'folder', path: '/home/me/notes', ctx },
      ],
      removed: [],
    })
    const grouped = chatPickerOptions('chat-1', groups)
    expect(grouped.map((o) => [o.label, o.kind === 'chat' ? undefined : o.group])).toEqual([
      ['Project folder', undefined],
      ['Gamma', 'Context'],
      ['notes', 'Context'],
      ['Alpha', 'Other repositories'],
      ['Beta', 'Other repositories'],
      ['Delta', 'Other repositories'],
    ])
    expect(resolveChatTarget(grouped, null, 'project:p-gamma').label).toBe('Gamma')
    expect(resolveChatTarget(grouped, ctx, 'project:p-gamma')).toMatchObject({ kind: 'folder', contextId: ctx })
  })

  it('keeps the selected target per chat and per host', () => {
    setSavedPanelTarget('host-a', 'chat-1', 'project:p-beta')
    setSavedPanelTarget('host-a', 'chat-2', 'project:p-alpha')
    setSavedPanelTarget('host-b', 'chat-1', 'project:p-gamma')
    expect(getSavedPanelTarget('host-a', 'chat-1')).toBe('project:p-beta')
    expect(getSavedPanelTarget('host-a', 'chat-2')).toBe('project:p-alpha')
    expect(getSavedPanelTarget('host-b', 'chat-1')).toBe('project:p-gamma')
    // Choosing the project's own folder is a choice too: it does not open on a repository again.
    setSavedPanelTarget('host-a', 'chat-1', null)
    expect(getSavedPanelTarget('host-a', 'chat-1')).toBe('chat-1')
    expect(resolveChatTarget(options, 'chat-1', 'project:p-beta').kind).toBe('chat')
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

  it('names the project for terminals opened from a chat picker', () => {
    expect(terminalTargetTitle({ kind: 'chat', value: 'c', contextId: 'c', label: 'This chat' })).toBeUndefined()
    expect(
      terminalTargetTitle({
        kind: 'project',
        value: 'project:p-a',
        contextId: 'project:p-a',
        projectId: 'p-a',
        label: 'Alpha',
      }),
    ).toBe('Alpha')
  })
})
