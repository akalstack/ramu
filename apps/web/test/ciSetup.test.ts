import { isValidElement, type ReactNode } from 'react'
import type { CiPreview } from '@ramu/shared/ciWorkflow'
import type { Repository } from '@ramu/shared/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({
  values: [] as unknown[],
  effects: [] as (() => void)[],
  stateIndex: 0,
  effectIndex: 0,
}))

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState(initial: unknown) {
    const index = hooks.stateIndex++
    if (!(index in hooks.values)) hooks.values[index] = initial
    return [
      hooks.values[index],
      (value: unknown) => {
        hooks.values[index] = value
      },
    ]
  },
  useEffect(run: () => (() => void) | void) {
    const index = hooks.effectIndex++
    if (!(index in hooks.effects)) hooks.effects[index] = run() ?? (() => {})
  },
}))

const mockInvoke = vi.fn()
const mockRefresh = vi.fn(async () => {})
const mockOpenTask = vi.fn()
const mockOpenView = vi.fn()

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, vars?: Record<string, string | number>) =>
    vars ? value.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? '')) : value,
}))
vi.mock('../src/components/desktop-checkbox', () => ({ Checkbox: 'checkbox' }))
vi.mock('../src/components/row-button', () => ({ RowButton: 'row-button' }))
vi.mock('../src/Menu', () => ({ Dialog: 'dialog' }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: mockInvoke }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ refresh: mockRefresh, openTask: mockOpenTask, openView: mockOpenView }),
  useWorkspaceOf: () => ({ refresh: mockRefresh, openTask: mockOpenTask, openView: mockOpenView }),
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: { provider: 'claude', model: 'sonnet', effort: 'medium', access: 'full' } }),
}))

import { CiSetupDialog } from '../src/sidebar/projects/CiSetup'

function render(props: Parameters<typeof CiSetupDialog>[0]) {
  hooks.stateIndex = 0
  hooks.effectIndex = 0
  const tree = CiSetupDialog(props)
  return {
    tree,
    dialog: tree.props as {
      title: string
      confirmLabel: string
      confirmDisabled: boolean
      busy: boolean
      error: string | null
      onConfirm: () => void
      onCancel: () => void
    },
  }
}

function findCheckbox(tree: ReactNode): { checked: boolean; onCheckedChange: (checked: boolean) => void } | null {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findCheckbox(child)
      if (found) return found
    }
    return null
  }
  if (!isValidElement<{ children?: ReactNode }>(tree)) return null
  if (typeof tree.type === 'function') return findCheckbox((tree.type as (p: unknown) => ReactNode)(tree.props))
  if (tree.type === 'checkbox') return tree.props as { checked: boolean; onCheckedChange: (checked: boolean) => void }
  return findCheckbox(tree.props.children)
}

function textOf(tree: ReactNode): string {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  if (Array.isArray(tree)) return tree.map(textOf).join(' ')
  if (!isValidElement<{ children?: ReactNode }>(tree)) return ''
  if (typeof tree.type === 'function') return textOf((tree.type as (p: unknown) => ReactNode)(tree.props))
  return textOf(tree.props.children)
}

const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

const repo: Repository = {
  id: 'repo-1',
  projectId: 'proj-1',
  name: 'demo',
  root: '/tmp/demo',
}

const preview: CiPreview = {
  forge: 'github',
  path: '.github/workflows/ci.yml',
  defaultBranch: 'main',
  exists: false,
  requireByDefault: true,
}

beforeEach(() => {
  hooks.values = []
  hooks.effects = []
  mockInvoke.mockReset()
  mockRefresh.mockClear()
  mockOpenTask.mockClear()
  mockOpenView.mockClear()
})

afterEach(() => {
  for (const dispose of hooks.effects) dispose()
})

describe('CiSetupDialog', () => {
  it('starts an agent thread for any stack and queues branch protection when checked', async () => {
    mockInvoke.mockImplementation(async (method: string) => {
      if (method === 'ci.preview') return preview
      if (method === 'tasks.create') return { id: 'task-1' }
      if (method === 'tasks.setup') return [{ setupState: 'ready' }]
      if (method === 'ci.requireOnPullRequest') return undefined
      if (method === 'agent.start') return { id: 'session-1' }
      throw new Error(`Unexpected invoke: ${method}`)
    })
    const onClose = vi.fn()
    const onOpened = vi.fn()
    const props = { project: { id: 'proj-1', name: 'Demo' }, repos: [repo], onClose, onOpened }

    render(props)
    await settle()
    const ready = render(props)
    expect(ready.dialog.confirmLabel).toBe('Set up with AI')
    expect(textOf(ready.tree)).toContain('An agent will inspect the repository, write .github/workflows/ci.yml')
    expect(findCheckbox(ready.tree)?.checked).toBe(true)

    ready.dialog.onConfirm()
    await settle()

    expect(mockInvoke).toHaveBeenCalledWith('tasks.create', {
      projectId: 'proj-1',
      title: 'Set up CI',
      mode: 'worktree',
    })
    expect(mockInvoke).toHaveBeenCalledWith('tasks.setup', 'task-1')
    expect(mockInvoke).toHaveBeenCalledWith('ci.requireOnPullRequest', 'task-1', 'proj-1', 'repo-1')
    expect(mockInvoke).toHaveBeenCalledWith(
      'agent.start',
      'task-1',
      expect.stringContaining('Look up and use the latest stable versions'),
      expect.objectContaining({ provider: 'claude' }),
      [],
      [],
    )
    expect(mockRefresh).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
    expect(onOpened).toHaveBeenCalledWith('task-1', 'session-1')
  })

  it('skips queueing branch protection when the checkbox is unchecked', async () => {
    mockInvoke.mockImplementation(async (method: string) => {
      if (method === 'ci.preview') return { ...preview, exists: true, requireByDefault: false }
      if (method === 'tasks.create') return { id: 'task-2' }
      if (method === 'tasks.setup') return [{ setupState: 'ready' }]
      if (method === 'agent.start') return { id: 'session-2' }
      throw new Error(`Unexpected invoke: ${method}`)
    })
    const onClose = vi.fn()
    const props = { project: { id: 'proj-1', name: 'Demo' }, repos: [repo], onClose }

    render(props)
    await settle()
    const ready = render(props)
    expect(textOf(ready.tree)).toContain('main already has .github/workflows/ci.yml')
    expect(findCheckbox(ready.tree)?.checked).toBe(false)

    ready.dialog.onConfirm()
    await settle()

    expect(mockInvoke).not.toHaveBeenCalledWith(
      'ci.requireOnPullRequest',
      expect.anything(),
      expect.anything(),
      expect.anything(),
    )
    expect(mockOpenTask).toHaveBeenCalledWith('task-2')
    expect(mockOpenView).toHaveBeenCalledWith('task-2', { kind: 'agent', sessionId: 'session-2' })
  })

  it('cleans up the created worktree thread if agent.start fails', async () => {
    mockInvoke.mockImplementation(async (method: string) => {
      if (method === 'ci.preview') return { ...preview, requireByDefault: false }
      if (method === 'tasks.create') return { id: 'task-3' }
      if (method === 'tasks.setup') return [{ setupState: 'ready' }]
      if (method === 'agent.start') throw new Error('Provider not signed in')
      if (method === 'tasks.delete') return undefined
      throw new Error(`Unexpected invoke: ${method}`)
    })
    const onClose = vi.fn()
    const props = { project: { id: 'proj-1', name: 'Demo' }, repos: [repo], onClose }

    render(props)
    await settle()
    render(props).dialog.onConfirm()
    await settle()

    expect(mockInvoke).toHaveBeenCalledWith('tasks.delete', 'task-3', true)
    expect(onClose).not.toHaveBeenCalled()
    expect(render(props).dialog.error).toBe('Provider not signed in')
  })
})
