import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { openDb } from '../src/db'
import { SubmittedRequests } from '../src/agent/submittedRequests'
import { RPC_RESULTS } from '@ramu/shared/rpcResults.generated'
import { checkRpcResult } from '@ramu/shared/rpcResults'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import type { HandlerContext } from '../src/ipc/types'

const session = '11111111-1111-4111-8111-111111111111'

const setup = (submittedRequests?: SubmittedRequests) => {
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
    submittedRequests,
  } as unknown as HandlerContext
  const handlers = registerAgentHandlers(ctx)
  return { agents, handler: handlers['agent.submit']!, once: handlers['agent.submit']! }
}

const call = (handler: { args: { parse(input: unknown): unknown }; run: unknown }, input: unknown[]) =>
  (handler.run as (...args: unknown[]) => Promise<unknown>)(...(handler.args.parse(input) as unknown[]))

describe('agent.submit, the app’s send path', () => {
  it('answers what the API declares, whatever the dispatcher reports, so a client accepts the send', async () => {
    const { agents, handler } = setup()
    const args = handler.args.parse([session, 'Use cents', 'steer', [], []]) as unknown[]
    const answer: unknown = await (handler.run as (...input: unknown[]) => Promise<unknown>)(...args)
    const sent = [session, 'Use cents', 'steer', [], undefined, true, undefined, false, false, undefined]
    expect(agents.submit).toHaveBeenCalledWith(...sent)
    // A client checks every answer against the declared result; "got string" here is what broke sending.
    expect(() => checkRpcResult(RPC_RESULTS, 'agent.submit', answer)).not.toThrow()
    expect(answer).toBeUndefined()
  })
})

describe('agent.submit under a message id, a phone sending a follow-up again', () => {
  it('queues one request id once, even when the repeat arrives while the first is still running', async () => {
    const db = openDb(':memory:')
    const { agents, once } = setup(new SubmittedRequests(db))
    let release!: () => void
    agents.submit.mockImplementationOnce(
      () => new Promise<'steered'>((resolve) => (release = () => resolve('steered'))),
    )
    const first = call(once, [session, 'Use cents', 'queue', [], [], 'outbox-1'])
    const repeat = call(once, [session, 'Use cents', 'queue', [], [], 'outbox-1'])
    await new Promise((resolve) => setTimeout(resolve, 0))
    release()
    const answers = await Promise.all([first, repeat])
    expect(answers).toEqual([undefined, undefined])
    await call(once, [session, 'Use cents', 'queue', [], [], 'outbox-1'])
    expect(agents.submit).toHaveBeenCalledTimes(1)
    expect(() => checkRpcResult(RPC_RESULTS, 'agent.submit', answers[0])).not.toThrow()
    // Another message is its own request.
    await call(once, [session, 'Use cents', 'queue', [], [], 'outbox-2'])
    expect(agents.submit).toHaveBeenCalledTimes(2)
  })

  it('hands the request id on as the message’s own id', async () => {
    const { agents, once } = setup(new SubmittedRequests(openDb(':memory:')))
    await call(once, [session, 'Use cents', 'queue', [], [], 'message-1'])
    expect((agents.submit.mock.calls[0] as unknown[]).at(-1)).toBe('message-1')
  })

  it('remembers a taken request across a host restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-submit-once-'))
    try {
      const path = join(dir, 'ramu.db')
      const before = openDb(path)
      const first = setup(new SubmittedRequests(before))
      await call(first.once, [session, 'Use cents', 'steer', [], [], 'outbox-1'])
      before.close()
      const after = openDb(path)
      const restarted = setup(new SubmittedRequests(after))
      await call(restarted.once, [session, 'Use cents', 'steer', [], [], 'outbox-1'])
      expect(restarted.agents.submit).not.toHaveBeenCalled()
      after.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('lets a request the host turned down be sent again', async () => {
    const { agents, once } = setup(new SubmittedRequests(openDb(':memory:')))
    agents.submit.mockRejectedValueOnce(new Error('Provider switch in progress. Try again in a moment.'))
    await expect(call(once, [session, 'Go', 'queue', [], [], 'outbox-1'])).rejects.toThrow('Provider switch')
    await call(once, [session, 'Go', 'queue', [], [], 'outbox-1'])
    expect(agents.submit).toHaveBeenCalledTimes(2)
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

describe('agent.stop, the phone’s Stop button', () => {
  it('stops only the turn’s helpers, never the threads this one started', async () => {
    const agents = {
      get: () => ({ id: session, taskId: 'task', state: 'running' }),
      isRecoveryPending: () => false,
      hasRunningTasks: () => false,
      stopAndWait: vi.fn(async () => {}),
    }
    const threads = {
      stopHelpers: vi.fn(async () => ({ stopped: 0 })),
      stopChildren: vi.fn(async () => ({ stopped: 2 })),
    }
    const handler = registerAgentHandlers({ agents, threads } as unknown as HandlerContext)['agent.stop']!
    await (handler.run as (...input: unknown[]) => Promise<unknown>)(session)
    expect(threads.stopHelpers).toHaveBeenCalledWith('task')
    expect(threads.stopChildren).not.toHaveBeenCalled()
  })
})

describe('agent.start under a message id, a device sending a first message again', () => {
  it('starts one id once, and answers a repeat with the session the first one made', async () => {
    const started: { id: string }[] = []
    const agents = {
      startReviewed: vi.fn(async (..._args: unknown[]) => {
        started.push({ id: `session-${started.length + 1}` })
        return started.at(-1)!
      }),
      list: () => started,
    }
    const ctx = {
      agents,
      workspace: { getTask: () => ({ id: 'task', status: 'open' }), agentScope: () => ({ covers: ['/repo'] }) },
      attachmentStore: { resolve: () => [] },
      withContext: async (_workspace: unknown, _taskId: string, text: string) => text,
      lock: { runMany: (_keys: string[], fn: () => Promise<unknown>) => fn() },
      submittedRequests: new SubmittedRequests(openDb(':memory:')),
    } as unknown as HandlerContext
    const start = registerAgentHandlers(ctx)['agent.start']!
    const input = ['task', 'Use cents', undefined, [], [], undefined, 'message-1']
    const first = await call(start, input)
    expect(await call(start, input)).toEqual(first)
    expect(agents.startReviewed).toHaveBeenCalledTimes(1)
    expect(agents.startReviewed.mock.calls[0]!.at(-1)).toBe('message-1')
  })
})
