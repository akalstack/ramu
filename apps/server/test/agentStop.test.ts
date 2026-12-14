import { expect, it, vi } from 'vitest'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import type { HandlerContext } from '../src/ipc/types'

const session = '11111111-1111-4111-8111-111111111111'

it.each([
  ['idle', 0],
  ['running', 1],
] as const)('stopping a %s thread stops the threads it started %i times', async (state, times) => {
  const stopChildren = vi.fn(async () => ({ stopped: 0 }))
  const agents = {
    get: () => ({ taskId: 'task', state }),
    isRecoveryPending: () => false,
    hasRunningTasks: () => false,
    stopAndWait: vi.fn(async () => {}),
  }
  const handler = registerAgentHandlers({ agents, threads: { stopChildren } } as unknown as HandlerContext)[
    'agent.stop'
  ]!
  await (handler.run as (id: string) => Promise<unknown>)(session)
  expect(agents.stopAndWait).toHaveBeenCalledWith(session)
  expect(stopChildren).toHaveBeenCalledTimes(times)
})
