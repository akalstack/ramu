// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type AgentSessionInfo, type Task } from '@ramu/shared/types'

// "Continue in new …" follows the item's own kind: a chat goes on in a new chat, a thread in a new thread.

const state = vi.hoisted(() => ({
  calls: [] as unknown[][],
  begun: [] as unknown[][],
  opened: [] as string[],
  task: null as unknown,
}))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/Menu', () => ({
  Dialog: ({ title, confirmLabel, children }: { title: string; confirmLabel: string; children?: ReactNode }) =>
    createElement('div', { 'data-title': title, 'data-confirm': confirmLabel }, children),
}))
vi.mock('@/components/desktop-checkbox', () => ({ Checkbox: () => createElement('input') }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    invoke: async (...args: unknown[]) => {
      state.calls.push(args)
      if (args[0] === 'agent.continuationPrompt') return 'Summary of the chat'
      if (args[0] === 'chats.start') return { taskId: 'chat-2' }
      return {}
    },
  }),
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: unknown) => String(error) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspaceActions: () => ({
    task: () => state.task,
    refresh: async () => {},
    openTask: (taskId: string) => state.opened.push(taskId),
  }),
}))
vi.mock('../src/workspace/beginThread', () => ({
  beginThread: async (...args: unknown[]) => {
    state.begun.push(args)
  },
}))

const { useContinueInNewChat } = await import('../src/views/agent/hooks/useContinueInNewChat')
const { ContinueChatDialog } = await import('../src/views/agent/components/ContinueChatDialog')

const session = { id: 'session-1', taskId: 'task-1', settings: { provider: 'claude' } } as unknown as AgentSessionInfo
const chat = {
  id: 'task-1',
  title: 'Plans for the week',
  projectId: NO_PROJECT,
  mode: 'current',
  channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
} as Task
const thread = { id: 'task-1', title: 'Fix login', projectId: 'project-1', mode: 'current' } as Task

beforeEach(() => {
  state.calls = []
  state.begun = []
  state.opened = []
})

const continueFrom = async (task: Task) => {
  state.task = task
  const { result } = renderHook(() =>
    useContinueInNewChat({ session, pendingSettings: null, setError: (message) => expect(message).toBeNull() }),
  )
  await act(() => result.current.continueInNewChat())
}

it('continues a chat in a new chat with its summary, never a project thread', async () => {
  await continueFrom(chat)
  expect(state.calls.map((call) => call[0])).toEqual([
    'agent.continuationPrompt',
    'chats.start',
    'tasks.rename',
    'agent.start',
  ])
  expect(state.calls[2]).toEqual(['tasks.rename', 'chat-2', 'Continue: Plans for the week'])
  expect(state.calls[3]?.slice(0, 3)).toEqual(['agent.start', 'chat-2', 'Summary of the chat'])
  expect(state.begun).toEqual([])
  expect(state.opened).toEqual(['chat-2'])
})

it('continues a thread in a new thread in the same project', async () => {
  await continueFrom(thread)
  expect(state.calls.map((call) => call[0])).toEqual(['agent.continuationPrompt'])
  expect(state.begun).toHaveLength(1)
  expect(state.begun[0]?.[2]).toMatchObject({ projectId: 'project-1', title: 'Continue: Fix login' })
})

it('asks in chat words for a chat and in thread words for a thread', () => {
  const dialog = (chat: boolean) =>
    renderToStaticMarkup(
      createElement(ContinueChatDialog, { busy: false, chat, canUseWorktree: false, onCancel() {}, onConfirm() {} }),
    )
  expect(dialog(true)).toContain('data-title="Continue in a new project?"')
  expect(dialog(true)).toContain('data-confirm="Continue in new project"')
  expect(dialog(true)).not.toMatch(/thread/i)
  expect(dialog(false)).toContain('data-confirm="Continue in new thread"')
  expect(dialog(false)).toContain('Start a new thread in this checkout')
})
