import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

const { CLEAR_UNDO_MS, clearAfterUndo } = await import('../src/chat/clearChat')

beforeEach(() => {
  vi.useFakeTimers()
  toasts.added.length = 0
  toasts.closed.length = 0
})
afterEach(() => vi.useRealTimers())

describe('Clear conversation', () => {
  it('asks the host to clear only once Undo was not taken in time', async () => {
    const clear = vi.fn(async () => ({ cleared: true }))
    clearAfterUndo(clear)
    expect(toasts.added[0]!.title).toBe('Conversation cleared')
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
})
