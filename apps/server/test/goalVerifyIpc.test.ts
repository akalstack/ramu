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
