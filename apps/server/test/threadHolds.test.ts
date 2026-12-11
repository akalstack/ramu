import { afterEach, expect, it } from 'vitest'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { AdmissionQueue } from '../src/background/admission'
import { threadHolds } from '../src/ipc/threadOps'
import type { HandlerContext } from '../src/ipc/types'

const queue = new AdmissionQueue({ pressure: () => ({ memory: true, cpu: false }), running: () => 0, limit: () => 4 })
afterEach(() => queue.stop())

const holdsWith = (sessions: Partial<AgentSessionInfo>[]) =>
  threadHolds({
    admission: queue,
    agents: { list: () => sessions } as unknown as HandlerContext['agents'],
  })

it('says a thread waits for room to start until it has an agent, then for its next turn, and nothing while it works', () => {
  queue.enter('thread', () => {})
  expect(holdsWith([])('thread')).toMatchObject({ kind: 'room' })
  expect(holdsWith([])('thread')).not.toHaveProperty('next')
  expect(holdsWith([{ id: 'main', state: 'idle' }])('thread')).toMatchObject({ kind: 'room', next: true })
  // The person's own turn runs while a goal's continuation is in line: the thread is working, not waiting.
  expect(holdsWith([{ id: 'main', state: 'running' }])('thread')).toBeNull()
  // A helper at work is not the thread's own agent.
  expect(
    holdsWith([
      { id: 'main', state: 'idle' },
      { id: 'helper', parentId: 'main', state: 'running' },
    ])('thread'),
  ).toMatchObject({ next: true })
  expect(holdsWith([])('other')).toBeNull()
})

it('says a working thread is paused while the host holds its commands suspended', () => {
  const paused = { commands: 1, why: 'memory' as const, since: 5 }
  const holds = threadHolds({
    admission: queue,
    agents: { list: () => [{ id: 'main', state: 'running' }] } as unknown as HandlerContext['agents'],
    pauser: { holdOf: (taskId: string) => (taskId === 'building' ? paused : null) } as HandlerContext['pauser'],
  })
  expect(holds('building')).toEqual({ kind: 'room', host: expect.any(String), paused })
  expect(holds('other')).toBeNull()
})
