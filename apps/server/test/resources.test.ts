import { describe, expect, it, vi } from 'vitest'
import { AUTO_STOP_IDLE_MS, ResourceService } from '../src/background/resources'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { cpuPercent, idleAgents, lowMemoryDetail, roomNeeded, strainedLoad } from '@ramu/shared/resources'
import { deviceMayInvoke, HOST_METHODS } from '../src/remote/access'

const gb = 1024 ** 3
const sources = (idle: string[] = []) => ({ roots: () => [], idleThreads: () => new Set(idle) })

it('shares one read between callers and skips ps until someone looks', async () => {
  const table = vi.fn(async () => [])
  const service = new ResourceService(sources(), async () => null, table)
  await service.check()
  expect(table).not.toHaveBeenCalled()
  await Promise.all([service.snapshot(), service.snapshot()])
  await service.snapshot()
  expect(table).toHaveBeenCalledTimes(1)
})

it('calls a host low only after two checks, and clears on recovery', async () => {
  let availableBytes = 0.5 * gb
  const service = new ResourceService(
    sources(),
    async () => ({ totalBytes: 16 * gb, availableBytes }),
    async () => [],
  )
  await service.check()
  expect(service.host().low).toBeNull()
  await service.check()
  expect(service.host().low).toMatchObject({ availableBytes: 0.5 * gb, idleThreads: [] })
  availableBytes = 8 * gb
  await service.check()
  expect(service.host().low).toBeNull()
})

/** Cores in use at whatever share `use.now` says, read half a minute apart, so each check sees the last interval only. */
const measured = (use: { now: number }) => {
  const times = { busy: 0, total: 0 }
  let at = 0
  return {
    readCpu: () => {
      times.total += 30_000
      times.busy += 30_000 * use.now
      return { ...times }
    },
    now: () => (at += 30_000),
  }
}

it('reads pressure from low memory or a saturated processor, each over two checks in a row', async () => {
  let availableBytes = 8 * gb
  const use = { now: 0.95 }
  const cpu = measured(use)
  const checked = vi.fn()
  const service = new ResourceService(
    sources(),
    async () => ({ totalBytes: 16 * gb, availableBytes }),
    async () => [],
    () => 0.95,
    () => 8,
    cpu.readCpu,
    cpu.now,
  )
  service.sampleCpu()
  service.checked = checked
  await service.check()
  expect(service.pressure()).toBeNull()
  await service.check()
  expect(service.pressure()).toEqual({ memory: false, cpu: true })
  expect(service.host().pressure).toEqual({ memory: false, cpu: true })
  expect(checked).toHaveBeenCalledTimes(2)
  use.now = 0.2
  availableBytes = 0.5 * gb
  // A saturated processor clears only after two calm checks in a row.
  await service.check()
  expect(service.pressure()).toEqual({ memory: false, cpu: true })
  await service.check()
  expect(service.pressure()).toEqual({ memory: true, cpu: false })
  availableBytes = 8 * gb
  await service.check()
  expect(service.host().pressure).toBeUndefined()
})

it('reports the load average with the cores it is shared by, and keeps a busy processor busy until it calms', async () => {
  let load = 1.1
  const use = { now: 0.95 }
  const cpu = measured(use)
  const service = new ResourceService(
    sources(),
    async () => null,
    async () => [],
    () => load,
    () => 10,
    cpu.readCpu,
    cpu.now,
  )
  service.sampleCpu()
  await service.check()
  await service.check()
  expect(service.host()).toMatchObject({
    pressure: { cpu: true },
    load: { average: 11, cores: 10 },
    cpu: { used: 0.95, cores: 10 },
  })
  // Just under saturated is not calm: the processor stays busy rather than flickering.
  use.now = 0.85
  await service.check()
  await service.check()
  expect(service.pressure()?.cpu).toBe(true)
  use.now = 0.5
  await service.check()
  expect(service.pressure()?.cpu).toBe(true)
  await service.check()
  expect(service.pressure()).toBeNull()
  load = 0
  await service.check()
  expect(service.host().load).toBeUndefined()
})

it('keeps process figures from viewers and paired hosts', () => {
  expect(viewerMayInvoke('resources.snapshot')).toBe(false)
  expect(viewerMayInvoke('resources.host')).toBe(false)
  expect(HOST_METHODS.has('resources.snapshot')).toBe(false)
})

it('keeps terminal thread methods to this host’s own socket', () => {
  const owner = { id: 'phone', kind: 'device', role: 'owner' } as never
  const host = { id: 'vps', kind: 'host' } as never
  expect(deviceMayInvoke(owner, 'terminalThreads.start')).toBe(false)
  expect(deviceMayInvoke(host, 'terminalThreads.start')).toBe(false)
  expect(deviceMayInvoke(owner, 'threads.continueHere')).toBe(true)
  expect(deviceMayInvoke(host, 'threads.continueHere')).toBe(false)
  for (const method of ['threads.continuationPackage', 'threads.prepareChat', 'threads.continueChatHere']) {
    expect(deviceMayInvoke(owner, method)).toBe(true)
    expect(deviceMayInvoke(host, method)).toBe(false)
    expect(deviceMayInvoke({ id: 'phone', kind: 'device', role: 'viewer' } as never, method)).toBe(false)
  }
})

it('refuses writing tools to a read-only reviewer, even with full access', async () => {
  const { createCanUseTool } = await import('../src/agent/permissions')
  const canUse = createCanUseTool({
    settings: { provider: 'claude-code', model: '', effort: null, access: 'full', autoFallback: false },
    pending: new Map(),
    record: () => {},
    setState: () => {},
    readOnly: true,
  })
  const signal = new AbortController().signal
  await expect(canUse('Edit', { file_path: 'a' }, { signal, toolUseID: 't' } as never)).resolves.toMatchObject({
    behavior: 'deny',
  })
  await expect(canUse('Bash', { command: 'rm -rf x' }, { signal, toolUseID: 't' } as never)).resolves.toMatchObject({
    behavior: 'deny',
  })
})

it('marks each thread idle as of now, even from a cached reading, and counts only idle agents as freed', async () => {
  const idle = new Set(['a'])
  const roots = [
    { pid: 10, taskId: 'a', item: { kind: 'agent' as const, id: 's-a', name: 'A' } },
    { pid: 11, taskId: 'a', item: { kind: 'terminal' as const, id: 't-a', name: 'dev server' } },
    { pid: 20, taskId: 'b', item: { kind: 'agent' as const, id: 's-b', name: 'B' } },
  ]
  const rows = [
    { pid: 10, ppid: process.pid, rssBytes: 300, cpu: 0 },
    { pid: 11, ppid: process.pid, rssBytes: 900, cpu: 0 },
    { pid: 20, ppid: process.pid, rssBytes: 500, cpu: 5 },
  ]
  const service = new ResourceService(
    { roots: () => roots, idleThreads: () => idle },
    async () => null,
    async () => rows,
  )
  const first = await service.snapshot()
  expect(Object.fromEntries(first.threads.map((thread) => [thread.taskId, thread.idle]))).toEqual({ a: true, b: false })
  // The terminal's memory stays: stopping idle agents leaves servers and terminals running.
  expect(idleAgents(first.threads)).toEqual({ taskIds: ['a'], bytes: 300 })
  // Thread a started a turn after the reading was taken.
  idle.clear()
  expect(idleAgents((await service.snapshot()).threads).taskIds).toEqual([])
})

it('stops idle agents on its own only while low, only of threads idle a while, and says what it freed', async () => {
  let availableBytes = 0.5 * gb
  let running = new Set(['a', 'b'])
  const idleFor: Record<string, number> = { a: 30 * 60_000, b: 60_000 }
  const stopAgents = vi.fn(async (taskIds: string[]) => {
    running = new Set([...running].filter((id) => !taskIds.includes(id)))
    return taskIds
  })
  const service = new ResourceService(
    {
      roots: () =>
        [...running].map((taskId, index) => ({
          pid: 10 + index,
          taskId,
          item: { kind: 'agent' as const, id: `s-${taskId}`, name: taskId },
        })),
      idleThreads: () => new Set(['a', 'b']),
      idleFor: (taskId) => idleFor[taskId] ?? 0,
      stopAgents,
    },
    async () => ({ totalBytes: 16 * gb, availableBytes }),
    async () => [...running].map((taskId, index) => ({ pid: 10 + index, ppid: process.pid, rssBytes: gb, cpu: 0 })),
  )
  // One low minute is not enough.
  await service.check()
  expect(stopAgents).not.toHaveBeenCalled()
  await service.check()
  // Only a, idle half an hour; b moved a minute ago and may be read right now.
  expect(stopAgents).toHaveBeenCalledExactlyOnceWith(['a'])
  const low = service.host().low!
  expect(low.stopped).toMatchObject({ threads: 1, bytes: gb })
  expect(low.idleThreads).toEqual(['b'])
  expect(lowMemoryDetail(low).map((line) => line.text)).toEqual([
    'Stopped {0} idle agents, freeing {1} GB',
    '{0} idle threads use {1} GB',
  ])
  // Plenty free again: nothing more is stopped and the row goes.
  availableBytes = 8 * gb
  await service.check()
  expect(service.host().low).toBeNull()
  expect(stopAgents).toHaveBeenCalledTimes(1)
})

it('stops the dev servers of threads idle half an hour that keep a saturated processor busy, and nothing else', async () => {
  const stopServers = vi.fn(async (_taskIds: string[]) => {})
  const idleFor: Record<string, number> = { old: 45 * 60_000, recent: 5 * 60_000, quiet: 45 * 60_000 }
  const commands: Record<string, number> = { old: 380, recent: 400, quiet: 5 }
  const service = new ResourceService(
    {
      roots: () =>
        Object.keys(commands).map((taskId, index) => ({
          pid: 10 + index,
          taskId,
          item: { kind: 'command' as const, id: `c-${taskId}`, name: taskId },
        })),
      idleThreads: () => new Set(Object.keys(commands)),
      idleFor: (taskId) => idleFor[taskId] ?? 0,
      stopServers,
    },
    async () => ({ totalBytes: 16 * gb, availableBytes: 8 * gb }),
    async () =>
      Object.values(commands).map((cpu, index) => ({ pid: 10 + index, ppid: process.pid, rssBytes: gb, cpu })),
    () => 3,
    () => 8,
    cores(0.97),
  )
  service.sampleCpu()
  await service.check()
  expect(stopServers).not.toHaveBeenCalled()
  await service.check()
  expect(stopServers).toHaveBeenCalledExactlyOnceWith(['old'])
  // The thread using the most of the busy processor is named, with what it runs, so it can be stopped from Needs you.
  const busiest = { taskId: 'recent', cpu: 400, items: [{ kind: 'command', id: 'c-recent' }] }
  expect(service.host().cpuCause).toMatchObject({ kind: 'thread', ramu: 100, thread: busiest })
  expect(service.host().overloaded).toMatchObject(busiest)
})

it('names the other apps, and no thread, when they are what keeps the processor busy', async () => {
  const programs = new Map([
    [10, '/usr/local/bin/node'],
    [20, '/Applications/VMware Fusion.app/Contents/Library/vmware-vmx'],
    [21, '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/MacOS/OrbStack Helper'],
    [22, '/Applications/OrbStack.app/Contents/MacOS/OrbStack'],
  ])
  const service = new ResourceService(
    {
      roots: () => [{ pid: 10, taskId: 'a', item: { kind: 'agent' as const, id: 's-a', name: 'a' } }],
      idleThreads: () => new Set(),
    },
    async () => ({ totalBytes: 16 * gb, availableBytes: 8 * gb }),
    async () => [
      { pid: 10, ppid: process.pid, rssBytes: gb, cpu: 60 },
      { pid: 20, ppid: 1, rssBytes: gb, cpu: 400 },
      { pid: 21, ppid: 1, rssBytes: gb, cpu: 200 },
      { pid: 22, ppid: 1, rssBytes: gb, cpu: 100 },
    ],
    () => 3,
    () => 8,
    cores(0.97),
    Date.now,
    async () => programs,
  )
  service.sampleCpu()
  await service.check()
  await service.check()
  expect(service.host().cpuCause).toEqual({ kind: 'apps', ramu: 8, apps: ['VMware Fusion', 'OrbStack'] })
  // Nothing for a device that only knows the thread form to blame.
  expect(service.host().overloaded).toBeUndefined()
})

it('names no busiest thread while the processor has room', async () => {
  const service = new ResourceService(
    {
      roots: () => [{ pid: 10, taskId: 'a', item: { kind: 'agent' as const, id: 's-a', name: 'a' } }],
      idleThreads: () => new Set(),
    },
    async () => ({ totalBytes: 16 * gb, availableBytes: 8 * gb }),
    async () => [{ pid: 10, ppid: process.pid, rssBytes: gb, cpu: 90 }],
    () => 0.2,
    () => 8,
    cores(0.1),
  )
  service.sampleCpu()
  await service.check()
  await service.check()
  expect(service.host().overloaded).toBeUndefined()
  expect(service.host().cpuCause).toBeUndefined()
})

it('reports what runs and what waits with each reading', async () => {
  const waits = {
    running: { agents: 3, devices: 0, heavyCommands: 1, servers: 1, subagents: 0 },
    waiting: [{ taskId: 't2', title: 'Add the index', position: 1, why: 'memory' as const }],
  }
  const service = new ResourceService(
    { ...sources(), waits: () => waits },
    async () => null,
    async () => [],
  )
  expect((await service.snapshot()).waits).toEqual(waits)
})

/** Cores whose time is this share busy, 10 seconds of 8 cores between each reading. */
const cores = (busy: number) => {
  let elapsed = 0
  return () => {
    elapsed += 80_000
    return { busy: elapsed * busy, total: elapsed }
  }
}

describe('when the processor counts as busy', () => {
  const service = (load: number, busy: number) => {
    const clock = { at: 0 }
    const resources = new ResourceService(
      sources(),
      async () => ({ totalBytes: 64 * gb, availableBytes: 32 * gb }),
      async () => [{ pid: 10, ppid: process.pid, rssBytes: gb, cpu: 40 }],
      () => load / 8,
      () => 8,
      cores(busy),
      () => (clock.at += 10_000),
    )
    resources.sampleCpu()
    return resources
  }

  it('reads a Mac waiting on disk as calm: load 16.2 on 8 cores with 29% CPU in use', async () => {
    const resources = service(16.2, 0.29)
    await resources.check()
    await resources.check()
    expect(resources.pressure()).toBeNull()
    // A load from waiting on disk is not a busy processor.
    expect(strainedLoad(resources.cpuNow())).toBeNull()
    expect(resources.host()).toMatchObject({ load: { average: 16.2, cores: 8 }, cpu: { used: 0.29, cores: 8 } })
    // The Resources page's CPU meter shows the same measured use.
    const snapshot = await resources.snapshot()
    expect(cpuPercent(snapshot.hostCpu!, snapshot.cores)).toBe('29%')
  })

  it('reads busy cores as busy after two checks, and says so with the meter’s figure', async () => {
    const resources = service(9.6, 0.96)
    await resources.check()
    expect(resources.pressure()).toBeNull()
    await resources.check()
    expect(resources.pressure()).toEqual({ memory: false, cpu: true })
    expect(strainedLoad(resources.cpuNow())).toBeCloseTo(1.2)
    const host = resources.host()
    expect(roomNeeded({ why: 'processor' }, host)).toMatch(
      /CPU 96% of 8 cores in use, load 9\.6, under 75% counts as calm/,
    )
  })
})

it('frees agents resting a few minutes at once when a start waits for memory, at most once a minute', async () => {
  let running = new Set(['a', 'b'])
  const idleFor: Record<string, number> = { a: 5 * 60_000, b: 60_000 }
  const stopAgents = vi.fn(async (taskIds: string[]) => {
    running = new Set([...running].filter((id) => !taskIds.includes(id)))
    return taskIds
  })
  const service = new ResourceService(
    {
      roots: () =>
        [...running].map((taskId, index) => ({
          pid: 10 + index,
          taskId,
          item: { kind: 'agent' as const, id: `s-${taskId}`, name: taskId },
        })),
      idleThreads: () => new Set(['a', 'b']),
      idleFor: (taskId) => idleFor[taskId] ?? 0,
      stopAgents,
    },
    async () => ({ totalBytes: 16 * gb, availableBytes: 0.5 * gb }),
    async () => [...running].map((_taskId, index) => ({ pid: 10 + index, ppid: process.pid, rssBytes: gb, cpu: 0 })),
  )
  await service.makeRoom(100_000)
  // a rested five minutes; b moved a minute ago and may be read now.
  expect(stopAgents).toHaveBeenCalledExactlyOnceWith(['a'])
  idleFor.b = 10 * 60_000
  await service.makeRoom(130_000)
  expect(stopAgents).toHaveBeenCalledOnce()
  await service.makeRoom(170_000)
  expect(stopAgents).toHaveBeenLastCalledWith(['b'])
})

it("stops long-idle agents under the system's memory pressure, though memory still reads as available", async () => {
  const stopAgents = vi.fn(async (taskIds: string[]) => taskIds)
  const service = new ResourceService(
    {
      ...sources(),
      roots: () => [{ pid: 10, taskId: 'a', item: { kind: 'agent', id: 's', name: 'Agent' } }],
      idleThreads: () => new Set(['a']),
      idleFor: () => AUTO_STOP_IDLE_MS,
      stopAgents,
    },
    async () => ({ totalBytes: 16 * gb, availableBytes: 6 * gb }),
    async () => [{ pid: 10, ppid: 1, rssBytes: gb, cpu: 0 }],
  )
  let level: 'normal' | 'warn' = 'normal'
  service.memoryLevel = async () => level
  await service.check()
  await service.check()
  level = 'warn'
  await service.check()
  expect(stopAgents).not.toHaveBeenCalled()
  await service.check()
  expect(stopAgents).toHaveBeenCalledWith(['a'])
  // Memory is not low, so nothing is announced or held back for it.
  expect(service.host().low).toBeNull()
})

it('calls memory critical only when little is left and the system agrees, twice in a row, never for a busy processor', async () => {
  const gb = 1024 ** 3
  let available = 1 * gb
  let level: 'normal' | 'warn' | 'critical' | null = 'normal'
  const service = new ResourceService(
    sources(),
    async () => ({ totalBytes: 16 * gb, availableBytes: available }),
    async () => [],
    () => 9,
    () => 4,
  )
  service.memoryLevel = async () => level
  const twice = async () => {
    await service.check()
    await service.check()
    return service.memoryCritical()
  }
  // Little is available, but the Mac itself is not short: its caches give way.
  expect(await twice()).toBe(false)
  level = 'warn'
  await service.check()
  expect(service.memoryCritical()).toBe(false)
  expect(await twice()).toBe(true)
  // The Mac warns while plenty is available.
  available = 6 * gb
  expect(await twice()).toBe(false)
  level = 'critical'
  expect(await twice()).toBe(true)
  // Where the system says nothing, what is available decides.
  level = null
  expect(await twice()).toBe(false)
  available = 1 * gb
  expect(await twice()).toBe(true)
})
