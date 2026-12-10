import { describe, expect, it, vi } from 'vitest'
import { beginThread } from '../src/workspace/beginThread'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({ isWorktreeCtx: (ctx: string) => ctx.startsWith('worktree:') }))
import { startCheckoutChat } from '../src/sidebar/scm/startCheckoutChat'

function host() {
  const calls: unknown[][] = []
  const invoke = vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args])
    if (method === 'thread.begin') return { task: { id: 'task-1' } }
    throw new Error(`unexpected ${method}`)
  })
  return { calls, invoke: invoke as never }
}

describe('starting a thread on the host', () => {
  it('asks the host to create and start it in one call, then lists and opens it from the answer before reading the lists again', async () => {
    const { calls, invoke } = host()
    const order: string[] = []
    const ws = {
      refresh: vi.fn(async () => void order.push('refresh')),
      showTask: vi.fn((task: { id: string }) => void order.push(`show:${task.id}`)),
      openTask: vi.fn((id: string) => void order.push(`open:${id}`)),
    }
    const id = await beginThread(ws, invoke, { projectId: 'p', title: 'Fix', mode: 'current' }, 'Do it', {
      settings: { model: 'm' } as never,
    })
    expect(id).toBe('task-1')
    expect(calls).toEqual([
      [
        'thread.begin',
        { projectId: 'p', title: 'Fix', mode: 'current' },
        undefined,
        'Do it',
        { model: 'm' },
        [],
        [],
        undefined,
      ],
    ])
    expect(order).toEqual(['show:task-1', 'open:task-1', 'refresh'])
  })

  it('a chat in the same checkout starts there without creating or starting anything from this window', async () => {
    const { calls, invoke } = host()
    const ws = {
      projectOf: () => ({ id: 'p' }),
      workspaceOf: () => 'worktree:w1',
      refresh: vi.fn(async () => {}),
      showTask: vi.fn(),
      openTask: vi.fn(),
    }
    await startCheckoutChat(ws as never, 'task-0', 'Notes', 'Write it down', {} as never, invoke)
    expect(calls.map((call) => call[0])).toEqual(['thread.begin'])
    expect(calls[0]![1]).toEqual({ projectId: 'p', title: 'Notes', mode: 'worktree', workspaceId: 'w1' })
    expect(ws.openTask).toHaveBeenCalledWith('task-1')
  })
})
