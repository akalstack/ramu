// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type RefObject } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LimitChoice } from '@ramu/shared/chat/startLimit'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type Task } from '@ramu/shared/types'
import { LimitMoveRow, useLimitMove } from '../src/models/LimitMove'
import type { LimitRoute } from '../src/models/useLimitRoute'
import { WaitingThreadsRow } from '../src/views/agent/components/WaitingThreads'

const state = vi.hoisted(() => ({
  invoke: vi.fn(),
  tasks: [] as unknown[],
  choice: null as unknown,
  toast: vi.fn(),
  refused: false,
}))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: state.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: state.tasks }),
  useWorkspaceSelect: vi.fn(),
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/chat/LazyBulkModelDialog', () => ({ BulkModelDialog: () => null }))
vi.mock('../src/settings/accountNames', () => ({
  useAccountLabel: () => (_provider: string, id: string) => (id === 'work' ? 'Work' : null),
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  modelDisplayName: (id: string) => id,
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('@/components/app-toaster', () => ({ notify: { add: state.toast } }))

const settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'opus', effort: null }
const on: LimitChoice = { provider: 'claude-code', model: 'sonnet', effort: null, accountId: 'default' }
const work: LimitChoice = { ...on, model: 'opus', accountId: 'work' }
const codex: LimitChoice = { provider: 'codex', model: 'gpt', effort: null, accountId: 'default' }
const thread = (id: string, extra: Partial<Task>) =>
  ({ id, projectId: 'p', reportsTo: 'chat', status: 'idle', createdAt: 1, ...extra }) as unknown as Task
const follow: RefObject<((next: AgentSettings) => void) | null> = { current: null }
const pick = vi.fn()
/** The choices as the strip draws them, or only the move behind them while they are closed. */
function Limit({ route, open, limited }: { route: LimitRoute; open: boolean; limited: boolean }) {
  const move = useLimitMove({ taskId: 'chat', settings: limited ? settings : null, route, follow })
  return open ? createElement(LimitMoveRow, { move, onPickModel: pick }) : null
}
const show = (extra: LimitRoute = {}, { open = true, limited = true } = {}) =>
  render(
    createElement(Limit, {
      route: { ...(state.choice ? { choice: state.choice as LimitChoice } : {}), ...extra },
      open,
      limited,
    }),
  )
const moved = () =>
  state.invoke.mock.calls.filter(([method]) => method === 'agent.configureBulk').map((call) => call[1])

beforeEach(() => {
  state.tasks = [
    { id: 'chat', projectId: 'no-project', channel: { id: 'ramu-chat', inApp: true }, status: 'idle', createdAt: 0 },
    thread('new-1', { startLimit: { on, until: 1 } }),
    thread('new-2', { startLimit: { on, until: 1 } }),
    thread('worked', { heldAt: { on, until: 1 } }),
  ]
  state.choice = work
  state.toast.mockReset()
  state.invoke.mockReset().mockImplementation(async (method: string, items: { taskId: string; choice: unknown }[]) => ({
    method,
    results: items.map(({ taskId, choice }) => ({ taskId, status: 'applied', previous: on, applied: choice })),
  }))
})
afterEach(cleanup)

it('moves the chat and the threads that have not begun in one press, with Undo for all of them', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Switch to Work' }))
  await waitFor(() => expect(state.toast).toHaveBeenCalled())
  expect(moved()).toEqual([
    [
      { taskId: 'chat', choice: { ...work, serviceTier: undefined } },
      // Another login only, so each keeps its own model.
      { taskId: 'new-1', choice: { ...on, accountId: 'work' } },
      { taskId: 'new-2', choice: { ...on, accountId: 'work' } },
    ],
  ])
  const toast = state.toast.mock.calls[0]![0]
  expect(toast.title).toBe('Changed the model of 3 threads')
  toast.actionProps.onClick()
  expect(moved()[1]).toEqual(['chat', 'new-1', 'new-2'].map((taskId) => ({ taskId, choice: on })))
})

it('takes a thread with work done only when ticked, and leaves the others when unticked', async () => {
  state.choice = codex
  show()
  const [unbegun, begun] = screen.getAllByRole('checkbox')
  expect(unbegun!.getAttribute('aria-checked')).toBe('true')
  expect(begun!.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(unbegun!)
  fireEvent.click(begun!)
  fireEvent.click(await screen.findByRole('button', { name: 'Switch to gpt' }))
  await waitFor(() => expect(moved()).toHaveLength(1))
  expect(moved()[0].map((item: { taskId: string }) => item.taskId)).toEqual(['chat', 'worked'])
  expect(moved()[0][1].choice).toEqual(codex)
})

it('takes the ticked threads along with a model picked in the picker, which changes the chat itself', async () => {
  state.choice = null
  show()
  expect(screen.queryByRole('button', { name: /Switch to / })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Switch model…' }))
  expect(pick).toHaveBeenCalledOnce()
  cleanup()
  // Off its limit a picked model takes nothing along; at it, the threads go along with the choices closed too.
  show({}, { limited: false })
  expect(follow.current).toBeNull()
  cleanup()
  show({}, { open: false })
  const { accountId: _none, ...anyLogin } = settings
  follow.current!({ ...anyLogin, provider: 'codex', model: 'gpt' })
  await waitFor(() => expect(moved()).toHaveLength(1))
  expect(moved()[0]).toEqual(
    ['new-1', 'new-2'].map((taskId) => ({
      taskId,
      choice: { provider: 'codex', model: 'gpt', effort: null, serviceTier: 'standard' },
    })),
  )
})

it('opens Provider fallback in Settings when no fallback can take over', () => {
  const opened = vi.fn()
  window.addEventListener('ramu:settings', opened)
  show({ noFallback: 'limited' })
  fireEvent.click(screen.getByRole('button', { name: 'Set up fallback' }))
  expect(opened.mock.calls[0]![0].detail).toEqual({ section: 'models', target: 'Provider fallback' })
  window.removeEventListener('ramu:settings', opened)
  cleanup()
  show()
  expect(screen.queryByRole('button', { name: 'Set up fallback' })).toBeNull()
})

describe('the line for threads a chat has waiting', () => {
  const RESET = new Date(2026, 9, 18, 15, 30).getTime()
  const limit = { on, until: RESET, moveTo: { ...on, accountId: 'work' }, noFallback: 'limited' as const }
  const line = (readOnly = false) => render(createElement(WaitingThreadsRow, { taskId: 'chat', readOnly }))
  beforeEach(() => {
    state.tasks = [
      state.tasks[0],
      thread('new-1', { startLimit: limit }),
      thread('new-2', { startLimit: limit }),
      thread('worked', { heldAt: limit }),
      thread('free', {}),
    ]
  })

  it('is one line for all of them, with why nothing takes over', async () => {
    line()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status').textContent).toMatch(
      /^3 threads are waiting at a limit until .*3:30.*\. No fallback model has room\.$/,
    )
    expect(screen.getByRole('button', { name: 'Set up fallback' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Move 3 threads to Work' }))
    await waitFor(() => expect(moved()).toHaveLength(1))
    expect(moved()[0].map((item: { taskId: string }) => item.taskId)).toEqual(['new-1', 'new-2', 'worked'])
  })

  it('leaves threads with work done where they are unless ticked, and shows a viewer only the words', () => {
    line()
    expect(screen.getByRole('button', { name: 'Move 2 threads to Work' })).toBeTruthy()
    cleanup()
    line(true)
    expect(screen.getByRole('status').textContent).toContain('3 threads are waiting at a limit')
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('goes away once there is room', () => {
    state.tasks = [state.tasks[0], thread('new-1', {})]
    line()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
