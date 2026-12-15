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
  it('starts from a slot per 4 GB, however little memory reads as available', async () => {
    const { state, limiter, tick } = host()
    state.memory = { totalBytes: 16 * GB, availableBytes: GB, swapOutBytes: 0 }
    await tick()
    // 16 GB and 10 cores: four agents, as the fixed limit gave, and a quarter of the cores for builds and tests.
    expect(limiter.agents()).toEqual({ limit: 4, reason: 'memory' })
    expect(limiter.heavy()).toEqual({ limit: 2, reason: 'cores' })
  })

  it('lowers the ceiling once agents here were measured to need more, never on one measurement', async () => {
    const peaks: Record<string, PeakStat> = { 'agent:p': { bytes: 5 * GB, samples: 2 } }
    const { state, limiter, tick } = host({ load: () => peaks })
    state.working = [{ taskId: 'a', projectId: 'p' }]
    await tick()
    expect(limiter.agents().limit).toBe(4)
    const trusted = host({ load: () => ({ 'agent:p': { bytes: 5 * GB, samples: 3 } }) })
    trusted.state.working = [{ taskId: 'a', projectId: 'p' }]
    await trusted.tick()
    // 14 GB beside the reserve holds two 5 GB agents.
    expect(trusted.limiter.agents()).toEqual({ limit: 2, reason: 'memory' })
  })

  it('halves the limit when the host swaps hard over a minute and gives it back a slot a minute', async () => {
    const { state, limiter, tick } = host()
    await tick()
    expect(limiter.agents().limit).toBe(4)
    state.memory = { totalBytes: 16 * GB, availableBytes: 10 * GB, swapOutBytes: 1 * GB }
    await tick()
    expect(limiter.agents()).toEqual({ limit: 2, reason: 'swap', moved: 'lowered' })
    expect(limiter.heavy()).toEqual({ limit: 1, reason: 'swap' })
    await tick()
    expect(limiter.agents().limit).toBe(2)
    await tick(60_000)
    expect(limiter.agents()).toEqual({ limit: 3, reason: 'swap', moved: 'lowered' })
    expect(limiter.heavy().limit).toBe(2)
  })

  it('takes a quarter off when the service paused for a second', async () => {
    const { state, limiter, tick } = host()
    await tick()
    state.pauseMs = 1400
    await tick()
    expect(limiter.agents()).toEqual({ limit: 3, reason: 'responsiveness', moved: 'lowered' })
  })

  it('cuts agents on the system memory pressure level, not on memory merely in use, and not for a busy processor', async () => {
    let level: 'normal' | 'warn' | 'critical' = 'normal'
    const { state, limiter, tick } = host({ memoryPressure: async () => level })
    state.low = true
    state.busy = true
    await tick()
    expect(limiter.agents()).toEqual({ limit: 4, reason: 'memory' })
    expect(limiter.heavy()).toEqual({ limit: 1, reason: 'processor' })
    level = 'warn'
    await tick()
    expect(limiter.agents()).toEqual({ limit: 2, reason: 'memory', moved: 'lowered' })
  })

  it('rises above the ceiling once small agents were measured and the host stayed calm while full', async () => {
    const MB = 1024 ** 2
    const peaks = { 'agent:p': { bytes: 600 * MB, samples: 5 } }
    let inUse = 4
    const level = { now: 'normal' as 'normal' | 'warn' | 'critical' }
    const { state, limiter, tick } = host({
      load: () => peaks,
      memoryPressure: async () => level.now,
      inUse: () => inUse,
    })
    state.memory = { totalBytes: 16 * GB, availableBytes: 4 * GB, swapOutBytes: 5 * GB }
    state.working = [{ taskId: 'a', projectId: 'p' }]
    // Before the first reading it is the size-based limit, not a raised one.
    expect(limiter.agents()).toEqual({ limit: 4, reason: 'memory' })
    for (let i = 0; i < 32; i++) await tick()
    // A lot of swap already used does not hold it: only the rate counts.
    expect(limiter.agents()).toEqual({ limit: 5, reason: 'measured', moved: 'raised', agentBytes: 600 * MB })
    expect(limiter.heavy()).toEqual({ limit: 2, reason: 'cores' })
    // Not using the slots it has: it stays where it is.
    inUse = 2
    for (let i = 0; i < 60; i++) await tick()
    expect(limiter.agents().limit).toBe(5)
    // Swapping hard: back off at once.
    inUse = 5
    state.memory = { ...state.memory, swapOutBytes: 5 * GB + 2 * GB }
    await tick()
    expect(limiter.agents()).toMatchObject({ limit: 2, reason: 'swap', moved: 'lowered' })
  })

  it('stays at the size-based limit where the system gives no pressure level, as on Linux and Windows', async () => {
    const { state, limiter, tick } = host({
      load: () => ({ 'agent:p': { bytes: 600 * 1024 ** 2, samples: 5 } }),
      inUse: () => 8,
    })
    state.working = [{ taskId: 'a', projectId: 'p' }]
    for (let i = 0; i < 360; i++) await tick()
    expect(limiter.agents()).toEqual({ limit: 4, reason: 'memory' })
    const windows = host({ load: () => ({ 'agent:p': { bytes: 600 * 1024 ** 2, samples: 5 } }), inUse: () => 8 })
    windows.state.memory = { totalBytes: 16 * GB, availableBytes: 8 * GB }
    windows.state.working = [{ taskId: 'a', projectId: 'p' }]
    for (let i = 0; i < 360; i++) await windows.tick()
    expect(windows.limiter.agents()).toEqual({ limit: 4, reason: 'memory' })
  })

  it("keeps the person's limit as a ceiling and still goes under it", async () => {
    const { state, limiter, tick } = host()
    state.chosen = 3
    await tick()
    expect(limiter.agents()).toEqual({ limit: 3, reason: 'chosen' })
    expect(limiter.automaticAgents().limit).toBe(4)
    state.low = true
    await tick()
    expect(limiter.agents()).toEqual({ limit: 2, reason: 'memory', moved: 'lowered' })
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

  it("lets a test device's learned size come down once devices hold less", async () => {
    const { state, tick } = host({ load: () => ({ device: { bytes: 10 * GB, samples: 3 } }) })
    state.working = [{ taskId: 'a', projectId: 'p' }]
    state.threads = [
      { taskId: 'a', rssBytes: 2 * GB, cpu: 0, items: [{ kind: 'device', id: 'd', name: 'Phone', rssBytes: 2 * GB }] },
    ]
    for (let index = 0; index < 3; index++) await tick()
    state.threads = []
    for (let index = 0; index < 3; index++) await tick()
    expect(state.saved.device).toEqual({ bytes: Math.round(9.2 * GB), samples: 4 })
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
    state.chosen = 3
    await tick()
    expect(limiter.agents()).toEqual({ limit: 2, reason: 'battery' })
    expect(limiter.heavy()).toEqual({ limit: 1, reason: 'battery' })
    battery = false
    await tick()
    expect(limiter.agents()).toEqual({ limit: 3, reason: 'chosen' })
    expect(limiter.heavy()).toEqual({ limit: 2, reason: 'cores' })
  })

  it('notifies changed() when either automatic limit moves so waiting queues wake promptly', async () => {
    let battery = true
    let changes = 0
    const { tick } = host({
      power: async () => ({ battery }),
      changed: () => {
        changes += 1
      },
    })
    await tick()
    const before = changes
    battery = false
    await tick()
    expect(changes).toBeGreaterThan(before)
  })
})
