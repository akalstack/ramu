import { describe, expect, it, vi } from 'vitest'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import type { HandlerContext } from '../src/ipc/types'

const session = '11111111-1111-4111-8111-111111111111'

describe('the goal check calls released apps still make', () => {
  it.each([
    ['agent.goal.verify', 'pnpm test'],
    ['agent.goal.verify', null],
    ['agent.goal.quick', false],
  ] as const)('accepts %s with %j and returns the goal unchanged', async (method, value) => {
    const goal = { id: 'g' }
    const agents = { getGoal: vi.fn(() => goal) }
    const handler = registerAgentHandlers({ agents } as unknown as HandlerContext)[method]!
    const run = handler.run as (...args: unknown[]) => unknown
    expect(await run(...(handler.args.parse([session, value]) as unknown[]))).toBe(goal)
    expect(agents.getGoal).toHaveBeenCalledWith(session)
  })
})

describe('clearing a goal', () => {
  const control = async (action: 'clear' | 'pause' | 'resume', doneAt: number | null) => {
    const agents = { get: () => ({ taskId: 'task' }), controlGoal: vi.fn(() => null) }
    const workspace = { getTask: () => ({ doneAt }), setDone: vi.fn() }
    const threads = { keepOpen: vi.fn() }
    const handler = registerAgentHandlers({ agents, workspace, threads } as unknown as HandlerContext)[
      'agent.goal.control'
    ]!
    await (handler.run as (...args: unknown[]) => unknown)(session, action)
    expect(agents.controlGoal).toHaveBeenCalledWith(session, action)
    return { setDone: workspace.setDone, keepOpen: threads.keepOpen }
  }

  it('leaves the thread as it is and keeps an open one open', async () => {
    const open = await control('clear', null)
    expect(open.setDone).not.toHaveBeenCalled()
    expect(open.keepOpen).toHaveBeenCalledWith('task')
    const done = await control('clear', 5)
    expect(done.setDone).not.toHaveBeenCalled()
    expect(done.keepOpen).not.toHaveBeenCalled()
  })

  it('is the only control that does: a pause changes nothing and a resume reopens', async () => {
    expect((await control('pause', null)).keepOpen).not.toHaveBeenCalled()
    expect((await control('resume', 5)).setDone).toHaveBeenCalledWith('task', false)
  })
})
