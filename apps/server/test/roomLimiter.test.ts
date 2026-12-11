import { describe, expect, it } from 'vitest'
import type { HostMemory, ThreadResources } from '@ramu/shared/resources'
import type { PeakStat } from '@ramu/shared/roomLimit'
import { RoomLimiter, type RoomLimiterSources } from '../src/background/roomLimiter'

const GB = 1024 ** 3

function host(over: Partial<RoomLimiterSources> = {}) {
  const state = {
    now: 0,
    memory: { totalBytes: 16 * GB, availableBytes: 10 * GB, swapOutBytes: 0 } as HostMemory | null,
    low: false,
    busy: false,
    pauseMs: 0,
    working: [] as { taskId: string; projectId: string }[],
    heavy: [] as { id: string; taskId: string; command: string }[],
    threads: [] as ThreadResources[],
    saved: {} as Record<string, PeakStat>,
    chosen: undefined as number | undefined,
  }
  const limiter = new RoomLimiter(
    {
      memory: async () => state.memory,
      totalBytes: () => 16 * GB,
      cores: () => 10,
      pressure: () => (state.low || state.busy ? { memory: state.low, cpu: state.busy } : null),
      pauseMs: () => state.pauseMs,
      threads: async () => state.threads,
      working: () => state.working,
      waiting: () => false,
      inUse: () => state.working.length,
      heavy: () => state.heavy,
      chosenAgents: () => state.chosen,
      chosenHeavy: () => undefined,
      load: () => ({}),
      save: (peaks) => {
        state.saved = { ...peaks }
      },
      ...over,
    },
    () => state.now,
  )
  const tick = async (ms = 10_000) => {
    state.now += ms
    await limiter.tick(true)
  }
  return { state, limiter, tick }
}

const agent = (taskId: string, bytes: number, extra = 0): ThreadResources => ({
  taskId,
  rssBytes: bytes + extra,
  cpu: 0,
  items: [{ kind: 'agent', id: taskId, name: 'Agent', rssBytes: bytes + extra }],
})

describe('RoomLimiter', () => {
  it('gives as many agents as fit in the memory left after the reserve', async () => {
    const { limiter, tick } = host()
    await tick()
    // 10 GB available less 2 GB kept free, at 1 GB an agent until this host has measured its own.
    expect(limiter.agents()).toEqual({ limit: 8, reason: 'memory' })
    expect(limiter.heavy()).toEqual({ limit: 2, reason: 'cores' })
  })

  it('sets aside what agents that just started will still grow by', async () => {
    const { state, limiter, tick } = host()
    state.working = [
      { taskId: 'a', projectId: 'p' },
      { taskId: 'b', projectId: 'p' },
    ]
    state.threads = [agent('a', 0.2 * GB), agent('b', 0.2 * GB)]
    state.memory = { totalBytes: 16 * GB, availableBytes: 5 * GB }
    await tick()
    // 3 GB spare, of which the two still expect 0.8 GB each: one more fits.
    expect(limiter.agents().limit).toBe(3)
  })

  it('halves the limit when the host swaps hard and gives it back a slot a minute', async () => {
    const { state, limiter, tick } = host()
    await tick()
    expect(limiter.agents().limit).toBe(8)
    state.memory = { totalBytes: 16 * GB, availableBytes: 10 * GB, swapOutBytes: 1 * GB }
    await tick()
    expect(limiter.agents()).toEqual({ limit: 4, reason: 'swap' })
    expect(limiter.heavy()).toEqual({ limit: 1, reason: 'swap' })
    await tick()
    expect(limiter.agents().limit).toBe(4)
    await tick(60_000)
    expect(limiter.agents()).toEqual({ limit: 5, reason: 'swap' })
    expect(limiter.heavy().limit).toBe(2)
  })

  it('takes a quarter off when the service paused for a second', async () => {
    const { state, limiter, tick } = host()
    await tick()
    state.pauseMs = 1400
    await tick()
    expect(limiter.agents()).toEqual({ limit: 6, reason: 'responsiveness' })
  })

  it("keeps the person's limit as a ceiling and still goes under it", async () => {
    const { state, limiter, tick } = host()
    state.chosen = 3
    await tick()
    expect(limiter.agents()).toEqual({ limit: 3, reason: 'chosen' })
    expect(limiter.automaticAgents().limit).toBe(8)
    state.low = true
    await tick()
    state.low = false
    state.chosen = 6
    expect(limiter.agents()).toEqual({ limit: 4, reason: 'memory' })
  })

  it("learns a project's agent and heavy command from the most each held", async () => {
    const { state, limiter, tick } = host()
    state.working = [{ taskId: 'a', projectId: 'p' }]
    state.threads = [agent('a', 0.4 * GB)]
    for (let index = 0; index < 3; index++) await tick()
    state.threads = [agent('a', 0.6 * GB)]
    for (let index = 0; index < 3; index++) await tick()
    state.heavy = [{ id: 'h1', taskId: 'a', command: 'pnpm test --run' }]
    state.threads = [agent('a', 0.6 * GB, 3 * GB)]
    for (let index = 0; index < 3; index++) await tick()
    state.heavy = []
    state.threads = [agent('a', 0.5 * GB)]
    for (let index = 0; index < 3; index++) await tick()
    expect(state.saved['heavy:p:pnpm test']).toEqual({ bytes: Math.round(3 * GB), samples: 1 })
    state.working = []
    state.threads = []
    for (let index = 0; index < 3; index++) await tick()
    expect(state.saved['agent:p']).toEqual({ bytes: Math.round(0.6 * GB), samples: 1 })
    // One measurement is not trusted yet: the larger of it and the default stands.
    state.working = [{ taskId: 'b', projectId: 'p' }]
    expect(limiter.expected()).toMatchObject({ agentBytes: GB, heavyBytes: 3 * GB })
  })

  it('does not read an idle host', async () => {
    let reads = 0
    const { limiter } = host({
      memory: async () => {
        reads += 1
        return null
      },
    })
    await limiter.tick()
    expect(reads).toBe(0)
  })
})

describe('RoomLimiter power', () => {
  it('caps agents and heavy commands on battery, under a chosen limit too', async () => {
    let battery = true
    const { state, limiter, tick } = host({ power: async () => ({ battery }) })
    state.chosen = 5
    await tick()
    expect(limiter.agents()).toEqual({ limit: 2, reason: 'battery' })
    expect(limiter.heavy()).toEqual({ limit: 1, reason: 'battery' })
    battery = false
    await tick()
    expect(limiter.agents()).toEqual({ limit: 5, reason: 'chosen' })
    expect(limiter.heavy()).toEqual({ limit: 2, reason: 'cores' })
  })
})
