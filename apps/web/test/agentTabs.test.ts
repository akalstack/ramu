import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { backgroundCommands } from '@ramu/shared/chat/backgroundCommands'
import type { AgentTask, TaskUiState, ViewDescriptor } from '@ramu/shared/types'
import { persistentTaskUi } from '@ramu/shared/workspace/sourceNavigation'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, args: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(args[key] ?? '')),
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), invokeOn: vi.fn(), ramu: { on: () => () => {} } }))
vi.mock('../src/workspace/workspaceLifetime', () => ({
  onWorkspaceVisibility: () => () => {},
  workspaceVisible: () => true,
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: vi.fn(), useHostRuntime: vi.fn() }))
vi.mock('../src/chat/AgentControls', () => ({
  providerName: (name: string) => (name === 'claude-code' ? 'Claude' : name),
}))
vi.mock('../src/models/ModelSets', () => ({
  modelDisplayName: (name: string) => name,
  useModelSets: () => ({ catalogs: [], preferences: null }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'host', invoke: vi.fn() }),
  useHostConnection: () => ({ offline: false }),
}))
vi.mock('../src/composer/usePanelDraft', () => ({
  usePanelDraft: () => ({ draft: '', setDraft: vi.fn(), putBack: vi.fn() }),
}))
vi.mock('../src/composer/Composer', () => ({
  Composer: ({ placeholder }: { placeholder?: string }) => createElement('textarea', { placeholder }),
}))
vi.mock('../src/views/agent/components/TranscriptList', () => ({
  TranscriptList: () => createElement('div', { 'data-transcript': 'panel' }),
}))
vi.mock('../src/views/agent/components/AgentRoster', () => ({
  AgentRoster: ({ tasks }: { tasks: AgentTask[] }) =>
    createElement(
      'ul',
      { 'data-roster': tasks.length },
      tasks.map((task) => createElement('li', { key: task.agentId }, task.name)),
    ),
}))

import {
  agentHistory,
  agentsTab,
  agentsTabShowing,
  clearAgentHistory,
  openAgentsTab,
  openCommandTab,
  popAgentHistory,
  registerAgentsHost,
  toggleAgentsTab,
  useAgentsTabMeta,
  type AgentsHost,
} from '../src/chat/agentTabs'
import { AgentTaskPanel } from '../src/views/agent/components/AgentTaskPanel'
import {
  activeViewAfterClose,
  focus,
  nextReturnViewId,
  viewKey,
  withoutUnknownViews,
  type ViewInput,
} from '../src/workspace/workspaceModel'

function makeStore(initial: TaskUiState = { views: [], activeViewId: null }) {
  const ws = {
    taskUi: { t: initial } as Record<string, TaskUiState>,
    workspaceOf: (taskId: string) => taskId,
    openView(taskId: string, view: ViewInput) {
      const state = ws.taskUi[taskId] ?? { views: [], activeViewId: null }
      const key = viewKey(view)
      const previous = state.views.find((v) => viewKey(v) === key)
      const base = (
        previous ? { ...previous, ...view } : { ...view, id: `${view.kind}-${state.views.length}` }
      ) as ViewDescriptor
      const returnViewId = nextReturnViewId(state, base, previous)
      const shown =
        (base.kind === 'agents' || base.kind === 'command') && returnViewId !== undefined
          ? ({ ...base, returnViewId } as ViewDescriptor)
          : base
      const views = previous ? state.views.map((v) => (v.id === shown.id ? shown : v)) : [...state.views, shown]
      ws.taskUi[taskId] = focus({ ...state, views }, shown)
    },
    activateView(taskId: string, viewId: string) {
      const state = ws.taskUi[taskId]!
      const view = state.views.find((v) => v.id === viewId)
      if (view) ws.taskUi[taskId] = focus(state, view)
    },
    closeView(taskId: string, viewId: string) {
      const state = ws.taskUi[taskId]!
      const closed = new Set([viewId])
      ws.taskUi[taskId] = {
        ...state,
        views: state.views.filter((v) => !closed.has(v.id)),
        activeViewId: activeViewAfterClose(state, closed),
      }
    },
  }
  return ws
}

const task = (over: Partial<AgentTask> & { agentId: string; name: string }): AgentTask => ({
  status: 'running',
  provider: 'claude-code',
  model: 'claude-sonnet-4-6',
  background: true,
  startedAt: 1000,
  canStop: true,
  ...over,
})

function makeHost(tasks: AgentTask[]): AgentsHost {
  return {
    taskId: 't',
    provider: 'claude-code',
    cwd: '/repo',
    live: true,
    offline: false,
    readOnly: false,
    tasks,
    earlierLeft: false,
    readEarlier: async () => {},
    providerCommands: [],
    events: [],
    results: new Map(),
    backgroundTerminals: { all: [], stale: false, error: null, open: vi.fn() },
    onStopTask: vi.fn(),
    onStopCommand: vi.fn(),
    onMessageTask: vi.fn(async () => {}),
  }
}

describe('Agents and Command tabs', () => {
  it('reuses one shared Agents tab per conversation and keeps other tabs in place', () => {
    const ws = makeStore({
      views: [
        { kind: 'file', id: 'f1', repoId: 'r', path: 'a.ts' },
        { kind: 'terminal', id: 'term1' },
      ],
      activeViewId: 'f1',
    })
    openAgentsTab(ws, 't', 's1', 'a1')
    expect(ws.taskUi.t!.views.map((v) => v.id)).toEqual(['f1', 'term1', 'agents-2'])
    expect(agentsTab(ws, 't', 's1')).toMatchObject({ agentId: 'a1', returnViewId: 'f1' })

    openAgentsTab(ws, 't', 's1', 'a2')
    expect(ws.taskUi.t!.views.map((v) => v.id)).toEqual(['f1', 'term1', 'agents-2'])
    expect(agentsTab(ws, 't', 's1')).toMatchObject({ agentId: 'a2', returnViewId: 'f1' })
  })

  it('gives an agent its own tab when opened in a new tab and reuses it on repeat', () => {
    const ws = makeStore()
    openAgentsTab(ws, 't', 's1', 'a1')
    openAgentsTab(ws, 't', 's1', 'a2', { newTab: true })
    openAgentsTab(ws, 't', 's1', 'a2', { newTab: true })
    expect(ws.taskUi.t!.views.filter((v) => v.kind === 'agents')).toHaveLength(2)
    expect(viewKey({ kind: 'agents', sessionId: 's1', agentId: 'a2', dedicated: true })).toBe('agents:s1:a2')
    expect(viewKey({ kind: 'agents', sessionId: 's1', agentId: 'a2' })).toBe('agents:s1')
  })

  it('tracks a path back for nested agents and resets it on top-level open', () => {
    clearAgentHistory('hist')
    const ws = makeStore()
    openAgentsTab(ws, 't', 'hist', 'parent')
    openAgentsTab(ws, 't', 'hist', 'child', { fromAgent: 'parent' })
    expect(agentHistory('hist')).toEqual(['parent'])
    expect(popAgentHistory('hist')).toBe('parent')
    expect(popAgentHistory('hist')).toBe('*')

    openAgentsTab(ws, 't', 'hist', 'parent')
    openAgentsTab(ws, 't', 'hist', 'child', { fromAgent: 'parent' })
    openAgentsTab(ws, 't', 'hist', 'other')
    expect(agentHistory('hist')).toEqual([])
  })

  it('toggles the shared Agents tab closed when on screen and open otherwise', () => {
    const ws = makeStore()
    toggleAgentsTab(ws, 't', 's1')
    expect(agentsTabShowing(ws, 't', 's1')).toBe(true)
    toggleAgentsTab(ws, 't', 's1')
    expect(agentsTabShowing(ws, 't', 's1')).toBe(false)
    expect(ws.taskUi.t!.views).toEqual([])
  })

  it('returns to whatever was active before opening the tab when closed', () => {
    const withBackgroundTab = makeStore({
      views: [{ kind: 'file', id: 'f1', repoId: 'r', path: 'a.ts' }],
      activeViewId: null,
    })
    openAgentsTab(withBackgroundTab, 't', 's1', 'a1')
    const tabId = withBackgroundTab.taskUi.t!.activeViewId!
    withBackgroundTab.closeView('t', tabId)
    expect(withBackgroundTab.taskUi.t!.activeViewId).toBeNull()

    const withOtherActive = makeStore({
      views: [
        { kind: 'file', id: 'f1', repoId: 'r', path: 'a.ts' },
        { kind: 'terminal', id: 'term1' },
      ],
      activeViewId: 'f1',
    })
    openAgentsTab(withOtherActive, 't', 's1', 'a1')
    withOtherActive.closeView('t', withOtherActive.taskUi.t!.activeViewId!)
    expect(withOtherActive.taskUi.t!.activeViewId).toBe('f1')
  })

  it('activates an existing terminal tab for the same command, otherwise opens a command tab', () => {
    const termCmd = backgroundCommands(
      [
        {
          id: 'term-uuid',
          taskId: 't',
          repoId: null,
          cwd: '/repo',
          command: 'pnpm dev',
          state: 'running',
          startedAt: 1,
          endedAt: null,
          exitCode: null,
          cursor: 0,
          capabilities: { inspect: true, stop: true, forceStop: true, input: true },
        },
      ],
      [],
    )[0]!
    const providerCmd = backgroundCommands(
      [],
      [{ agentId: 'cmd-1', name: 'pnpm test', status: 'running', startedAt: 2 }],
    )[0]!

    const withTerm = makeStore({
      views: [{ kind: 'terminal', id: 'term-view', backgroundId: 'term-uuid', backgroundTaskId: 't' }],
      activeViewId: null,
    })
    openCommandTab(withTerm, 't', 's1', termCmd)
    expect(withTerm.taskUi.t!.activeViewId).toBe('term-view')
    expect(withTerm.taskUi.t!.views).toHaveLength(1)

    const withoutTerm = makeStore()
    openCommandTab(withoutTerm, 't', 's1', termCmd)
    expect(withoutTerm.taskUi.t!.views[0]).toMatchObject({
      kind: 'command',
      commandId: 'term-uuid',
      commandKind: 'terminal',
    })
    openCommandTab(withoutTerm, 't', 's1', providerCmd)
    expect(withoutTerm.taskUi.t!.views).toHaveLength(1)
    expect(withoutTerm.taskUi.t!.views[0]).toMatchObject({
      kind: 'command',
      commandId: 'cmd-1',
      commandKind: 'provider',
    })
  })

  it('persists agents and command tabs and drops unknown future kinds', () => {
    const saved: TaskUiState = {
      views: [
        { kind: 'agent', id: 'chat', sessionId: 's1' },
        { kind: 'agents', id: 'ag', sessionId: 's1', agentId: 'a1' },
        { kind: 'command', id: 'cm', sessionId: 's1', commandId: 'c1', commandKind: 'provider' },
        { kind: 'future', id: 'f' } as never,
      ],
      activeViewId: 'f',
    }
    expect(persistentTaskUi(saved).views.map((v) => v.kind)).toEqual(['agent', 'agents', 'command'])
    const filtered = withoutUnknownViews(saved)
    expect(filtered.views.map((v) => v.kind)).toEqual(['agent', 'agents', 'command'])
    expect(filtered.activeViewId).toBe('chat')
  })

  it('exposes the right agent name and state priority for the tab lead', () => {
    const unregister = registerAgentsHost(
      'meta-s',
      makeHost([
        task({ agentId: 'done-1', name: 'Reader', status: 'completed' }),
        task({ agentId: 'need-1', name: 'Helper', status: 'running', waitingFor: 'input' }),
      ]),
    )
    try {
      const read = (agentId?: string) => {
        let result: ReturnType<typeof useAgentsTabMeta> | undefined
        renderToStaticMarkup(
          createElement(() => {
            result = useAgentsTabMeta('meta-s', agentId)
            return null
          }),
        )
        return result!
      }
      expect(read('done-1')).toEqual({ name: 'Reader', status: 'done' })
      expect(read('need-1')).toEqual({ name: 'Helper', status: 'needs-you' })
      expect(read('*')).toEqual({ name: null, status: 'needs-you' })
      expect(read('missing')).toEqual({ name: null, status: 'needs-you' })
    } finally {
      unregister()
    }
  })

  it('renders a compact header without a duplicate close button and falls back to the list for a missing agent', () => {
    const running = task({ agentId: 'a1', name: 'Audit auth' })
    const html = renderToStaticMarkup(
      createElement(AgentTaskPanel, {
        tasks: [running],
        openId: 'a1',
        events: [],
        results: new Map(),
        cwd: '/repo',
        live: true,
        sessionId: 's1',
        onSelect: vi.fn(),
        onBack: vi.fn(),
        onOpenNewTab: vi.fn(),
        onClose: vi.fn(),
        onStop: vi.fn(),
        onMessage: vi.fn(async () => {}),
      }),
    )
    expect(html).toContain('Audit auth')
    expect(html).toContain('Claude')
    expect(html).toContain('Background')
    expect(html).toContain('Stop')
    expect(html).toContain('Open in new tab')
    expect(html).not.toContain('aria-label="Close"')

    const missing = renderToStaticMarkup(
      createElement(AgentTaskPanel, {
        tasks: [running],
        openId: 'gone',
        dedicated: true,
        events: [],
        results: new Map(),
        cwd: '/repo',
        live: true,
        sessionId: 's1',
        onSelect: vi.fn(),
        onClose: vi.fn(),
        onStop: vi.fn(),
        onMessage: vi.fn(async () => {}),
      }),
    )
    expect(missing).toContain('This agent is no longer in this thread.')
    expect(missing).toContain('data-roster="1"')
  })
})
