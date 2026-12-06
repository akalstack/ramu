import { beforeEach, expect, it, vi } from 'vitest'
import { ActionCancelled, changeRow, createPendingChanges, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'

const add = vi.fn()
vi.mock('@/components/app-toaster', () => ({ notify: { add } }))

const { runThreadAction } = await import('../src/workspace/threadActions')

beforeEach(() => add.mockClear())

/** The store's own change path, with the pending changes a list would show. */
const store = () => {
  const pending = createPendingChanges<ThreadPatch>()
  return {
    pending,
    changeThread: <T>(taskId: string, patch: ThreadPatch, call: () => Promise<T>, key?: string) =>
      changeRow(pending, taskId, patch, call, key),
  }
}

it('shows the change before the host answers and keeps it once the host has it', async () => {
  const target = store()
  let answer!: () => void
  const action = runThreadAction(target, 't1', { doneAt: 1 }, () => new Promise<void>((resolve) => (answer = resolve)))
  expect(target.pending.patches('t1')).toEqual([{ doneAt: 1 }])
  answer()
  expect(await action).toBe(true)
  expect(target.pending.patches('t1')).toEqual([{ doneAt: 1 }])
  expect(add).not.toHaveBeenCalled()
})

it('takes the change back on a refusal and offers Retry, which runs it again', async () => {
  const target = store()
  const call = vi.fn().mockRejectedValueOnce(new Error('The host is offline')).mockResolvedValueOnce(undefined)
  expect(await runThreadAction(target, 't1', { pinnedAt: 5 }, call, 't1:pin')).toBe(false)
  expect(target.pending.patches('t1')).toEqual([])
  const toast = add.mock.calls[0]![0]
  expect(toast).toMatchObject({ type: 'error', title: 'Could not update thread', description: 'The host is offline' })
  expect(toast.actionProps.children).toBe('Retry')

  toast.actionProps.onClick()
  expect(target.pending.patches('t1')).toEqual([{ pinnedAt: 5 }])
  await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2))
  expect(add).toHaveBeenCalledOnce()
})

it('puts the row back quietly when the person keeps the work running', async () => {
  const target = store()
  const changed = await runThreadAction(target, 't1', { doneAt: 1 }, async () => {
    throw new ActionCancelled()
  })
  expect(changed).toBe(false)
  expect(target.pending.patches('t1')).toEqual([])
  expect(add).not.toHaveBeenCalled()
})

it('runs a double click once', async () => {
  const target = store()
  const call = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
  await Promise.all([
    runThreadAction(target, 't1', { doneAt: 1 }, call, 't1:done'),
    runThreadAction(target, 't1', { doneAt: null }, call, 't1:done'),
  ])
  expect(call).toHaveBeenCalledOnce()
})
