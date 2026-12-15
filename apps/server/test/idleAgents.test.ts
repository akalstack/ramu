import { expect, it, vi } from 'vitest'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { stopRestingAgents } from '../src/agent/idleAgents'

const session = (id: string, taskId: string, extra: Partial<AgentSessionInfo> = {}) =>
  ({ id, taskId, state: 'idle', ...extra }) as AgentSessionInfo

it('stops every resting agent though one fails, and says which', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const stop = vi.fn(async (id: string) => {
    if (id === 'b') throw new Error('it would not stop')
  })
  const result = await stopRestingAgents(
    {
      sessions: () => [
        session('a', 'one'),
        session('native:a:helper', 'one', { parentId: 'a', nativeTask: {} as AgentSessionInfo['nativeTask'] }),
        session('b', 'two'),
        session('c', 'three'),
        session('d', 'four', { state: 'running' }),
      ],
      keeps: (entry) => {
        // Reading a helper's row as a session is what used to fail the whole stop.
        if (entry.id.startsWith('native:')) throw new Error(`Unknown agent session ${entry.id}`)
        return false
      },
      stop,
    },
    ['one', 'two', 'three', 'four'],
  )
  expect(stop.mock.calls).toEqual([['a'], ['b'], ['c']])
  expect(result).toEqual({ stopped: ['one', 'three'], failed: [{ taskId: 'two', why: 'it would not stop' }] })
  expect(logged).toHaveBeenCalledOnce()
  logged.mockRestore()
})
