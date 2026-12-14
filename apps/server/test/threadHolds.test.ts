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

it('attaches room holders and wait timestamp to room and command holds', async () => {
  let clock = 5000
  const roomQueue = new AdmissionQueue(
    { pressure: () => null, running: () => 2, limit: () => 2 },
    () => {},
    () => clock,
  )
  const { CommandQueue } = await import('../src/background/commandQueue')
  const commands = new CommandQueue(
    () => 1,
    () => {},
    () => clock,
  )
  try {
    await commands.acquire({ taskId: 'holder-cmd', sessionId: 's-h', command: 'pnpm build' })
    clock = 6000
    roomQueue.enter('waiting-room', () => {})
    void commands.acquire({ taskId: 'waiting-cmd', sessionId: 's-w', command: 'pnpm test' })
    const holds = threadHolds({
      admission: roomQueue,
      commandQueue: commands,
      agents: { list: () => [] } as unknown as HandlerContext['agents'],
      roomHolders: (kind) =>
        kind === 'command'
          ? { agents: [], commands: [{ taskId: 'holder-cmd', title: 'Build desktop', command: 'pnpm build' }] }
          : {
              agents: [
                { taskId: 'a1', title: 'Fix login' },
                { taskId: 'a2', title: 'Update docs' },
              ],
              commands: [{ taskId: 'holder-cmd', title: 'Build desktop', command: 'pnpm build' }],
            },
    })
    expect(holds('waiting-room')).toMatchObject({
      kind: 'room',
      since: 6000,
      holders: {
        agents: [
          { taskId: 'a1', title: 'Fix login' },
          { taskId: 'a2', title: 'Update docs' },
        ],
        commands: [{ taskId: 'holder-cmd', title: 'Build desktop' }],
      },
    })
    expect(holds('waiting-cmd')).toMatchObject({
      kind: 'command',
      since: 6000,
      holders: {
        agents: [],
        commands: [{ taskId: 'holder-cmd', title: 'Build desktop' }],
      },
    })
  } finally {
    roomQueue.stop()
  }
})
