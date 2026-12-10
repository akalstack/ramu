import { describe, expect, it, vi } from 'vitest'
import { RPC_RESULTS } from '@ramu/shared/rpcResults.generated'
import { checkRpcResult } from '@ramu/shared/rpcResults'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import type { HandlerContext } from '../src/ipc/types'

const session = '11111111-1111-4111-8111-111111111111'

const setup = () => {
  const agents = {
    get: () => ({ id: session, taskId: 'task', covers: ['/repo'] }),
    // The dispatcher says how the message reached the thread; that stays on the server.
    submit: vi.fn(async () => 'steered' as const),
  }
  const ctx = {
    agents,
    workspace: { getTask: () => ({ id: 'task', status: 'open' }), setDone: vi.fn() },
    attachmentStore: { resolve: () => [] },
    withContext: async (_workspace: unknown, _taskId: string, text: string) => text,
    lock: { runMany: (_keys: string[], fn: () => Promise<unknown>) => fn() },
  } as unknown as HandlerContext
  return { agents, handler: registerAgentHandlers(ctx)['agent.submit']! }
}

describe('agent.submit, the app’s send path', () => {
  it('answers what the API declares, whatever the dispatcher reports, so a client accepts the send', async () => {
    const { agents, handler } = setup()
    const args = handler.args.parse([session, 'Use cents', 'steer', [], []]) as unknown[]
    const answer: unknown = await (handler.run as (...input: unknown[]) => Promise<unknown>)(...args)
    expect(agents.submit).toHaveBeenCalledWith(session, 'Use cents', 'steer', [], undefined, true)
    // A client checks every answer against the declared result; "got string" here is what broke sending.
    expect(() => checkRpcResult(RPC_RESULTS, 'agent.submit', answer)).not.toThrow()
    expect(answer).toBeUndefined()
  })
})

describe('agent.interrupt, the stop button', () => {
  it('stops the helpers the turn started with it, and answers what the API declares', async () => {
    const order: string[] = []
    const agents = {
      get: () => ({ id: session, taskId: 'task', parentId: null }),
      interrupt: vi.fn(async () => void order.push('interrupt')),
    }
    const threads = {
      stopHelpers: vi.fn(async () => {
        order.push('helpers')
        return { stopped: 1 }
      }),
    }
    const handler = registerAgentHandlers({ agents, threads } as unknown as HandlerContext)['agent.interrupt']!
    const answer: unknown = await (handler.run as (...input: unknown[]) => Promise<unknown>)(session)
    expect(threads.stopHelpers).toHaveBeenCalledWith('task')
    expect(order).toEqual(['interrupt', 'helpers'])
    expect(() => checkRpcResult(RPC_RESULTS, 'agent.interrupt', answer)).not.toThrow()
  })
})
