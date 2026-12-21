// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type RefObject } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LimitChoice } from '@ramu/shared/chat/startLimit'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type Task } from '@ramu/shared/types'
import { LimitMoveRow } from '../src/models/LimitMove'

const state = vi.hoisted(() => ({
  invoke: vi.fn(),
  tasks: [] as unknown[],
  choice: null as unknown,
  toast: vi.fn(),
  refused: false,
}))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: state.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks: state.tasks }) }))
vi.mock('../src/settings/Usage', () => ({ useAccountUsage: () => [] }))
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
const show = () =>
  render(createElement(LimitMoveRow, { sessionId: 's', taskId: 'chat', settings, readOnly: false, follow }))
const moved = () =>
  state.invoke.mock.calls.filter(([method]) => method === 'agent.configureBulk').map((call) => call[1])

beforeEach(() => {
  state.tasks = [
    { id: 'chat', projectId: 'no-project', channel: { id: 'ramu-chat', inApp: true }, status: 'idle', createdAt: 0 },
    thread('new-1', { startLimit: { on, until: 1 } }),
    thread('new-2', { startLimit: { on, until: 1 } }),
    thread('worked', { heldOn: on }),
  ]
  state.choice = work
  state.toast.mockReset()
  state.invoke.mockReset().mockImplementation(async (method: string, items: { taskId: string; choice: unknown }[]) =>
    method === 'agent.nextRoute'
      ? { state: 'stays', ...(state.choice ? { choice: state.choice } : {}) }
      : {
          results: items.map(({ taskId, choice }) => ({ taskId, status: 'applied', previous: on, applied: choice })),
        },
  )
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
  await waitFor(() => expect(state.invoke).toHaveBeenCalled())
  expect(screen.queryByRole('button', { name: /Switch/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Choose another…' })).toBeTruthy()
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
