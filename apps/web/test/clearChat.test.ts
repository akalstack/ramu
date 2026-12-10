import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'

const toasts = vi.hoisted(() => ({
  added: [] as { title: string; actionProps: { onClick: () => void } }[],
  closed: [] as string[],
}))
vi.mock('@/components/app-toaster', () => ({
  notify: {
    add: (toast: { title: string; actionProps: { onClick: () => void } }) => {
      toasts.added.push(toast)
      return `toast-${toasts.added.length}`
    },
    close: (id: string) => void toasts.closed.push(id),
  },
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))

const { CLEAR_UNDO_MS, clearAfterUndo, clearChatItems } = await import('../src/chat/clearChat')

const task = (own: Partial<Task>): Task =>
  ({ id: 't', projectId: 'p', title: 'T', status: 'idle', mode: 'current', createdAt: 0, ...own }) as Task

beforeEach(() => {
  vi.useFakeTimers()
  toasts.added.length = 0
  toasts.closed.length = 0
})
afterEach(() => vi.useRealTimers())

describe('Clear chat', () => {
  it('asks the host to clear only once Undo was not taken in time', async () => {
    const clear = vi.fn(async () => ({ cleared: true }))
    clearAfterUndo(clear)
    expect(toasts.added[0]!.title).toBe('Chat cleared')
    vi.advanceTimersByTime(CLEAR_UNDO_MS - 1)
    expect(clear).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(clear).toHaveBeenCalledOnce()
    expect(toasts.closed).toEqual(['toast-1'])
  })

  it('never clears once Undo is taken', () => {
    const clear = vi.fn(async () => ({ cleared: true }))
    clearAfterUndo(clear)
    toasts.added[0]!.actionProps.onClick()
    vi.advanceTimersByTime(CLEAR_UNDO_MS * 2)
    expect(clear).not.toHaveBeenCalled()
  })

  it('is offered in chats only', () => {
    const clear = async () => ({ cleared: true })
    expect(clearChatItems(task({}), clear)).toEqual([])
    const inApp = task({ projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true } })
    const chatApp = task({ projectId: NO_PROJECT, channel: { id: 'tg', name: 'Telegram' } })
    expect(clearChatItems(inApp, clear).map((item) => item.key)).toEqual(['clear-chat'])
    expect(clearChatItems(chatApp, clear).map((item) => item.key)).toEqual(['clear-chat'])
  })
})
