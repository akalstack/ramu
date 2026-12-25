import { translate } from '../src/i18n'
import { describe, expect, it } from 'vitest'
import {
  agentSafeName,
  roomNeeded,
  roomBreakdown,
  roomLineValues,
  roomLines,
  roomSummary,
  ROOM_WAIT_REASONS,
  heaviestThreads,
  appName,
  cpuCause,
  cpuCauseDetail,
  hostCpuCause,
  otherProcesses,
  nextCpuLoad,
  cpuTimes,
  cpuUsedBetween,
  strainedLoad,
  cpuBreakdown,
  cpuPercent,
  resourceThreadName,
  stopThreadResources,
  threadServerGroups,
  cpuShare,
  leftoverLabel,
  memorySize,
  memoryBreakdown,
  ramuTotalUsage,
  attributeProcesses,
  gigabytes,
  isLowMemory,
  parseMeminfo,
  parseVmStat,
  parseProcessTable,
  parseTopMemory,
  stopItemCall,
  threadActivity,
} from '../src/resources'

const KB = 1024

it('reads the process table and skips anything else', () => {
  expect(parseProcessTable('  10  1 2048 12,5\nnoise\n 11 10 1024 0.0\n')).toEqual([
    { pid: 10, ppid: 1, rssBytes: 2048 * KB, cpu: 12.5 },
    { pid: 11, ppid: 10, rssBytes: 1024 * KB, cpu: 0 },
  ])
})

it('reads host memory and refuses to guess', () => {
  expect(parseMeminfo('MemTotal:  1000 kB\nMemFree: 1 kB\nMemAvailable:  400 kB\n')).toEqual({
    totalBytes: 1000 * KB,
    availableBytes: 400 * KB,
  })
  expect(parseMeminfo('MemTotal: 1000 kB\n')).toBeNull()
  // Activity Monitor's Memory Used: app memory (anonymous less purgeable), wired and compressed; the rest is available.
  const vm = [
    'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
    'Pages free:                                    23854.',
    'Pages wired down:                             206045.',
    'Pages purgeable:                                 292.',
    'File-backed pages:                            153986.',
    'Anonymous pages:                              223084.',
    'Pages occupied by compressor:                 410412.',
  ].join('\n')
  const total = 16 * 1024 ** 3
  const used = (223084 - 292 + 206045 + 410412) * 16384
  expect(parseVmStat(vm, total)).toEqual({ totalBytes: total, availableBytes: total - used })
  expect(parseVmStat('nothing', total)).toBeNull()
})

it('counts each process once, and leaves unowned descendants with Ramu', () => {
  const row = (pid: number, ppid: number, rssBytes: number, cpu = 0) => ({ pid, ppid, rssBytes, cpu })
  const rows = [
    row(1, 0, 1),
    row(100, 1, 10),
    row(200, 100, 20, 80),
    row(201, 200, 30, 40),
    row(202, 100, 5),
    row(300, 200, 40),
    row(999, 1, 500),
  ]
  const root = (pid: number, taskId: string, id: string) => ({
    pid,
    taskId,
    item: { kind: 'agent' as const, id, name: id },
  })
  const result = attributeProcesses(rows, 100, [
    root(200, 'a', 'agent'),
    root(300, 'a', 'inner'),
    root(404, 'b', 'gone'),
  ])
  expect(result.ramuBytes).toBe(15)
  expect(result.threads).toHaveLength(1)
  expect(result.threads[0]).toMatchObject({ taskId: 'a', rssBytes: 90, cpu: 120 })
  expect(result.threads[0]!.items.map((item) => [item.id, item.rssBytes])).toEqual([
    ['agent', 50],
    ['inner', 40],
  ])
})

it('judges low memory against the host, capped on large machines', () => {
  const gb = 1024 ** 3
  expect(isLowMemory({ totalBytes: 16 * gb, availableBytes: gb })).toBe(true)
  expect(isLowMemory({ totalBytes: 16 * gb, availableBytes: 4 * gb })).toBe(false)
  expect(isLowMemory({ totalBytes: 128 * gb, availableBytes: 3 * gb })).toBe(false)
  expect(gigabytes(12.4 * gb)).toBe('12')
  expect(gigabytes(1.25 * gb)).toBe('1.3')
})

it('labels commands left running under finished work, and stops each kind its own way', () => {
  const items = [{ kind: 'command' as const, id: 'c', name: 'pnpm dev', rssBytes: 1 }]
  expect(threadActivity({ status: 'running' }, { items })).toBe('working')
  expect(threadActivity({ status: 'archived' }, { items })).toBe('left-running')
  expect(threadActivity({ status: 'idle', doneAt: 1 }, { items })).toBe('left-running')
  expect(threadActivity({ status: 'idle' }, { items })).toBe('idle')
  // A project's own terminal panel has no thread to finish.
  expect(threadActivity(undefined, { taskId: 'project:p1', items })).toBe('idle')
  expect(threadActivity(undefined, { taskId: 'worktree:w1', items })).toBe('idle')
  expect(threadActivity(undefined, { taskId: 'deleted-thread', items })).toBe('left-running')
  expect(stopItemCall('t', { kind: 'agent', id: 's' })).toEqual(['agent.stop', 's'])
  expect(stopItemCall('t', { kind: 'terminal', id: 'x' })).toEqual(['term.close', 'x'])
  expect(stopItemCall('t', { kind: 'command', id: 'c' })).toEqual(['term.background.stop', 't', 'c'])
  expect(stopItemCall('t', { kind: 'device', id: 'avd:pixel' })).toEqual(['testDevices.stop', 'avd:pixel'])
})

it('splits host memory for the bar without letting Ramu exceed what is used', () => {
  const memory = { totalBytes: 16, availableBytes: 6 }
  expect(memoryBreakdown(memory, 3, 1)).toEqual({ threads: 3, ramu: 1, other: 6, free: 6 })
  expect(memoryBreakdown(memory, 12, 4)).toEqual({ threads: 10, ramu: 0, other: 0, free: 6 })
})

it('reads CPU as a share of the whole host', () => {
  expect(cpuShare(200, 8)).toBe(0.25)
  expect(cpuShare(1200, 8)).toBe(1)
  expect(cpuShare(50)).toBe(0.5)
})

it('gives memory a unit, in megabytes under a gigabyte', () => {
  expect(memorySize(40 * 1024 * 1024)).toBe('40 MB')
  expect(memorySize(1.5 * 1024 ** 3)).toBe('1.5 GB')
  expect(memorySize(11.4 * 1024 ** 3)).toBe('11 GB')
})

it("puts a row's CPU on the same whole-host scale as the bar", () => {
  expect(cpuPercent(8, 8)).toBe('1%')
  expect(cpuPercent(3, 8)).toBe('0%')
  expect(cpuPercent(400, 8)).toBe('50%')
})

it('names what a thread without a title still runs', () => {
  const item = (kind: 'agent' | 'terminal' | 'command', name: string) => ({ kind, id: name, name, rssBytes: 0 })
  expect(leftoverLabel({ items: [item('agent', 'a'), item('command', 'dev'), item('terminal', 'Terminal')] })).toBe(
    'dev, Terminal',
  )
  expect(leftoverLabel({ items: ['a', 'b', 'c', 'd'].map((name) => item('command', name)) })).toBe('a, b +2')
  expect(leftoverLabel({ items: [item('agent', 'a')] })).toBeNull()
})

it('sums combined Ramu app, service and thread usage consistently with memoryBreakdown', () => {
  expect(
    ramuTotalUsage({
      memory: null,
      threads: [
        { taskId: 't1', rssBytes: 300, cpu: 40, items: [] },
        { taskId: 't2', rssBytes: 200, cpu: 15, items: [] },
      ],
      ramuBytes: 150,
      ramuCpu: 10,
    }),
  ).toEqual({
    threadBytes: 500,
    ramuBytes: 150,
    totalBytes: 650,
    rawThreadBytes: 500,
    rawRamuBytes: 150,
    threadCpu: 55,
    ramuCpu: 10,
    totalCpu: 65,
  })
  expect(
    ramuTotalUsage(
      {
        memory: { totalBytes: 16, availableBytes: 6 },
        threads: [{ taskId: 't1', rssBytes: 8, cpu: 120, items: [] }],
        ramuBytes: 3,
        ramuCpu: 10,
      },
      { rssBytes: 5, cpu: 25 },
    ),
  ).toEqual({
    threadBytes: 8,
    ramuBytes: 2,
    totalBytes: 10,
    rawThreadBytes: 8,
    rawRamuBytes: 8,
    threadCpu: 120,
    ramuCpu: 35,
    totalCpu: 155,
  })
})

it('splits host CPU into threads, Ramu, other apps and idle, never below what Ramu uses', () => {
  expect(cpuBreakdown(150, 50, 500, 8)).toEqual({
    capacity: 800,
    used: 500,
    threads: 150,
    ramu: 50,
    other: 300,
    idle: 300,
  })
  // An older host without a whole-host reading, or one that read lower than Ramu's processes, counts Ramu's share.
  expect(cpuBreakdown(150, 50, undefined, 1)).toEqual({
    capacity: 100,
    used: 200,
    threads: 150,
    ramu: 50,
    other: 0,
    idle: 0,
  })
  expect(cpuBreakdown(10, 0, 5, 0).capacity).toBe(100)
})

it('keeps openable servers apart from build daemons, one daemon line per process', () => {
  const server = (pid: number, port: number, daemon?: string) => ({
    taskId: 't',
    pid,
    port,
    host: '127.0.0.1' as const,
    process: 'java',
    web: false,
    owner: { kind: 'terminal' as const, id: 'x', name: 'zsh' },
    orphaned: false,
    daemon,
  })
  const groups = threadServerGroups([
    server(1, 3000),
    server(2, 4000, 'Gradle daemon'),
    server(2, 4001, 'Gradle daemon'),
    server(3, 5000, 'Kotlin daemon'),
  ])
  expect(groups.servers.map((entry) => entry.port)).toEqual([3000])
  expect(groups.daemons.map((entry) => entry.pid)).toEqual([2, 3])
  expect(groups.daemonNames).toEqual(['Gradle daemon', 'Kotlin daemon'])
})

it('names a thread by its title, else its project terminal, else what it still runs', () => {
  const items = [
    { kind: 'agent' as const, id: 'a', name: '', rssBytes: 1 },
    { kind: 'terminal' as const, id: 'b', name: 'vite', rssBytes: 1 },
  ]
  expect(resourceThreadName('Fix login', { taskId: 't', items })).toEqual({ text: 'Fix login', copy: false })
  expect(resourceThreadName(undefined, { taskId: 'project:p', items })).toEqual({
    text: 'Repository terminal',
    copy: true,
  })
  expect(resourceThreadName(undefined, { taskId: 't', items })).toEqual({ text: 'vite', copy: false })
  expect(resourceThreadName(undefined, { taskId: 't', items: items.slice(0, 1) })).toEqual({
    text: 'Untitled thread',
    copy: true,
  })
})

it('stops every item a thread holds through its own call, and stops at the first refusal', async () => {
  const calls: unknown[][] = []
  const thread = {
    taskId: 't',
    items: [
      { kind: 'agent' as const, id: 's1', name: '', rssBytes: 1 },
      { kind: 'command' as const, id: 'c1', name: 'dev', rssBytes: 1 },
      { kind: 'device' as const, id: 'd1', name: 'iPhone', rssBytes: 1 },
    ],
  }
  await stopThreadResources(async (...args) => void calls.push(args), 'h', thread)
  expect(calls).toEqual([
    ['h', 'agent.stop', 's1'],
    ['h', 'term.background.stop', 't', 'c1'],
    ['h', 'testDevices.stop', 'd1'],
  ])
  calls.length = 0
  await expect(
    stopThreadResources(
      async (...args) => {
        calls.push(args)
        throw new Error('no')
      },
      'h',
      thread,
    ),
  ).rejects.toThrow('no')
  expect(calls).toHaveLength(1)
})

it('calls the processor busy after two readings of high CPU use and free after two calm ones, ignoring single spikes', () => {
  const run = (readings: [number, number | null][]) =>
    readings.reduce<{ busy: boolean; streak: number }[]>(
      (states, [used, loadPerCore]) => [
        ...states,
        nextCpuLoad(states.at(-1) ?? { busy: false, streak: 0 }, { used, loadPerCore }),
      ],
      [],
    )
  const busy = (readings: [number, number | null][]) => run(readings).map((state) => state.busy)
  expect(
    busy([
      [0.95, 1],
      [0.3, 1],
      [0.95, 1],
      [0.3, 1],
    ]),
  ).toEqual([false, false, false, false])
  expect(
    busy([
      [0.95, 1],
      [0.95, 1],
      [0.3, 1],
      [0.95, 1],
      [0.8, 1],
      [0.8, 1],
      [0.5, 1],
      [0.5, 1],
    ]),
  ).toEqual([false, true, true, true, true, true, true, false])
  // A heavy load with little CPU in use is processes waiting on disk, not a busy processor.
  expect(
    busy([
      [0.29, 2.03],
      [0.29, 2.03],
      [0.29, 2.03],
    ]),
  ).toEqual([false, false, false])
  // The load tips nearly busy cores over; it never keeps calm cores busy.
  expect(
    busy([
      [0.8, 2],
      [0.8, 2],
    ]),
  ).toEqual([false, true])
  expect(
    busy([
      [0.8, 1],
      [0.8, 1],
    ]),
  ).toEqual([false, false])
  expect(
    busy([
      [0.8, 2],
      [0.8, 2],
      [0.5, 3],
      [0.5, 3],
    ]),
  ).toEqual([false, true, true, false])
})

it('measures CPU use from the cores’ times, and counts the load as strain only while the CPU is busy too', () => {
  const at = (user: number, idle: number) => cpuTimes([{ times: { user, nice: 0, sys: 0, idle, irq: 0 } }])
  expect(
    cpuTimes([
      { times: { user: 10, nice: 1, sys: 4, idle: 80, irq: 5 } },
      { times: { user: 20, nice: 0, sys: 0, idle: 80, irq: 0 } },
    ]),
  ).toEqual({ busy: 40, total: 200 })
  expect(cpuUsedBetween(at(100, 900), at(400, 1600))).toBe(0.3)
  expect(cpuUsedBetween(at(100, 900), at(100, 900))).toBeNull()
  expect(strainedLoad({ used: 0.29, loadPerCore: 2.03 })).toBeNull()
  expect(strainedLoad({ used: 0.9, loadPerCore: 2.03 })).toBe(2.03)
  expect(strainedLoad(null)).toBeNull()
})

it('lists the heaviest threads by CPU or memory, leaving out ones that use none', () => {
  const threads = [
    { taskId: 'a', cpu: 20, rssBytes: 900 },
    { taskId: 'b', cpu: 180, rssBytes: 100 },
    { taskId: 'c', cpu: 0, rssBytes: 0 },
    { taskId: 'd', cpu: 60, rssBytes: 400 },
  ]
  expect(heaviestThreads(threads, 'cpu', 2).map((thread) => thread.taskId)).toEqual(['b', 'd'])
  expect(heaviestThreads(threads, 'memory').map((thread) => thread.taskId)).toEqual(['a', 'd', 'b'])
})

describe('what keeps a busy processor busy', () => {
  const thread = (taskId: string, cpu: number) => ({
    taskId,
    cpu,
    items: [{ kind: 'agent' as const, id: `s-${taskId}`, name: taskId, rssBytes: 1 }],
  })
  const vmware = '/Applications/VMware Fusion.app/Contents/Library/vmware-vmx'
  const orbHelper = '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/MacOS/OrbStack Helper'
  const text = (cause: ReturnType<typeof cpuCause>, title = 'Build the site') => {
    const line = cpuCauseDetail(cause!, title)
    return translate('en', line.text, line.values)
  }

  it('groups helper processes under their app and names anything else by its executable', () => {
    expect(appName(vmware)).toBe('VMware Fusion')
    expect(appName(orbHelper)).toBe('OrbStack')
    expect(appName('/usr/libexec/opendirectoryd')).toBe('opendirectoryd')
    expect(appName('node')).toBe('node')
  })

  it('blames other apps, by name and with no thread to stop, when Ramu uses little of the CPU', () => {
    const cause = cpuCause([thread('a', 40)], 10, [
      { program: orbHelper, cpu: 150 },
      { program: vmware, cpu: 400 },
      { program: '/Applications/OrbStack.app/Contents/MacOS/OrbStack', cpu: 100 },
      { program: '/usr/sbin/notifyd', cpu: 5 },
    ])
    expect(cause).toEqual({ kind: 'apps', ramu: 7, apps: ['VMware Fusion', 'OrbStack'] })
    expect(text(cause)).toBe('Other apps are using most of the CPU (VMware Fusion, OrbStack)')
    // Many small processes and none worth naming.
    const spread = cpuCause(
      [thread('a', 10)],
      0,
      Array.from({ length: 40 }, (_, index) => ({ program: `/usr/libexec/d${index}`, cpu: 4 })),
    )
    expect(spread).toMatchObject({ kind: 'apps', apps: [] })
    expect(text(spread)).toBe('Other apps are using most of the CPU')
  })

  it('names a thread, to stop, only when it uses half the CPU in use and more than any other app', () => {
    const cause = cpuCause([thread('a', 500), thread('b', 30)], 10, [{ program: vmware, cpu: 200 }])
    expect(cause).toMatchObject({ kind: 'thread', ramu: 73, thread: { taskId: 'a', cpu: 500 } })
    expect(text(cause)).toBe('Build the site is using the most CPU')
    // The biggest of Ramu's threads, yet under half of what is in use.
    expect(
      cpuCause([thread('a', 300)], 0, [
        { program: vmware, cpu: 250 },
        { program: orbHelper, cpu: 200 },
      ]),
    ).toEqual({
      kind: 'mixed',
      ramu: 40,
      apps: ['VMware Fusion', 'OrbStack'],
    })
  })

  it('says both parts when a thread is one contributor among several', () => {
    // The reading from a report of a thread blamed for a load of 19 on 10 cores.
    const cause = cpuCause([thread('a', 60)], 0, [
      { program: '/Users/me/.local/bin/claude', cpu: 25 },
      { program: '/usr/libexec/opendirectoryd', cpu: 23 },
      { program: '/usr/libexec/logd', cpu: 8 },
      { program: '/System/Library/PrivateFrameworks/SkyLight.framework/Resources/WindowServer', cpu: 5 },
      { program: vmware, cpu: 4 },
      { program: orbHelper, cpu: 3 },
    ])
    expect(cause).toEqual({ kind: 'mixed', ramu: 47, apps: ['claude', 'opendirectoryd'] })
    expect(text(cause)).toBe('Ramu uses 47% of the CPU in use, other apps 53% (claude, opendirectoryd)')
    // Ramu's threads together hold the processor and no one of them does.
    const shared = cpuCause([thread('a', 300), thread('b', 300), thread('c', 300)], 0, [{ program: 'node', cpu: 20 }])
    expect(shared).toEqual({ kind: 'mixed', ramu: 98, apps: [] })
    expect(text(shared)).toBe('Ramu uses 98% of the CPU in use, other apps 2%')
  })

  it("counts Ramu's own windows as Ramu and reads nothing where no CPU is measured", () => {
    expect(
      cpuCause([thread('a', 10)], 0, [{ program: '/Applications/Ramu.app/Contents/MacOS/Ramu', cpu: 90 }]),
    ).toEqual({ kind: 'mixed', ramu: 100, apps: [] })
    expect(cpuCause([thread('a', 0)], 0, [{ program: 'node', cpu: 0 }])).toBeNull()
  })

  it('leaves out of the other processes whatever a thread or the service started', () => {
    const rows = [
      { pid: 1, ppid: 0, rssBytes: 1, cpu: 1 },
      { pid: 5, ppid: 1, rssBytes: 1, cpu: 1 },
      { pid: 6, ppid: 5, rssBytes: 1, cpu: 1 },
      { pid: 7, ppid: 6, rssBytes: 1, cpu: 1 },
      { pid: 9, ppid: 1, rssBytes: 1, cpu: 1 },
    ]
    const roots = [{ pid: 6, taskId: 'a', item: { kind: 'agent' as const, id: 's', name: 'a' } }]
    expect(otherProcesses(rows, 5, roots).map((row) => row.pid)).toEqual([1, 9])
  })

  it('reads a host that only names a thread as blaming that thread', () => {
    const overloaded = { taskId: 'a', cpu: 400, items: [] }
    expect(hostCpuCause({ overloaded })).toEqual({ kind: 'thread', ramu: 100, apps: [], thread: overloaded })
    const cpuCause = { kind: 'apps' as const, ramu: 5, apps: ['OrbStack'] }
    expect(hostCpuCause({ cpuCause })).toBe(cpuCause)
    expect(hostCpuCause({})).toBeNull()
  })
})

it('names processes for agents without environment assignments or credentials', () => {
  expect(agentSafeName('API_KEY=sk-live-abc123 pnpm dev')).toBe('pnpm dev')
  expect(agentSafeName('node')).toBe('node')
  expect(agentSafeName('ghp_0123456789abcdefghijABCDEFGHIJ012345')).not.toContain('ghp_0123456789')
  expect(agentSafeName('')).toBe('process')
})

it('says how much room a waiting start needs, by why it waits', () => {
  const gb = 1024 ** 3
  expect(roomNeeded({ why: 'agents', position: 1, running: 6, limit: 6 }, {})).toMatch(
    /^room for 1 more agent \(6 of 6/,
  )
  expect(roomNeeded({ why: 'agents', position: 3, running: 6, limit: 6 }, {})).toMatch(/^room for 3 more agents/)
  expect(
    roomNeeded(
      { why: 'memory', position: 1, running: 2, limit: 6 },
      { memory: { totalBytes: 32 * gb, availableBytes: 1.5 * gb } },
    ),
  ).toMatch(/^about 512 MB more free memory \(1\.5 GB is free, under 2\.0 GB counts as low\)/)
  expect(
    roomNeeded(
      { why: 'processor', position: 1, running: 2, limit: 6 },
      { load: { average: 12, cores: 8 }, cpu: { used: 0.934, cores: 8 } },
    ),
  ).toMatch(/CPU 93% of 8 cores in use, load 12, under 75% counts as calm/)
  expect(roomNeeded({ why: 'processor', position: 1, running: 2, limit: 6 }, {})).toMatch(
    /^the processor to calm down; a start held only by it goes after waiting 20 minutes$/,
  )
})

it('scales room usage for a meter and maps every wait reason to copy', () => {
  expect(
    roomBreakdown({
      used: 3.54,
      limit: 4,
      agents: 2,
      devices: 1,
      heavyCommands: 1,
      servers: 1,
    }),
  ).toEqual({
    used: 3.5,
    total: 4,
    agents: 2,
    devices: 1,
    heavy: 0.5,
    servers: 0.5,
    subagents: 0,
  })
  // When used exceeds the limit (for example after Start now), the bar's whole expands to fit it.
  expect(
    roomBreakdown({
      used: 5,
      limit: 4,
      agents: 5,
      devices: 0,
      heavyCommands: 0,
      servers: 0,
    }).total,
  ).toBe(5)
  expect(Object.keys(ROOM_WAIT_REASONS).sort()).toEqual(['agents', 'disk', 'memory', 'processor'])
})

it('says why more runs than the limit instead of a bare figure', () => {
  const say = (room: Parameters<typeof roomSummary>[0]) => {
    const summary = roomSummary(room)
    return [translate('en', summary.headline, summary.values), summary.note, summary.over]
  }
  // Within the limit: the plain figure and where the limit comes from.
  expect(say({ used: 2.5, limit: 3, agents: 2, automatic: false, startedByPerson: 2 })).toEqual([
    '2.5 of 3',
    'You chose this limit.',
    false,
  ])
  // Eight agents on a host that allows three, five of them the person's own.
  expect(say({ used: 8.5, limit: 3, agents: 8, automatic: false, startedByPerson: 5 })).toEqual([
    '8 agents running · limit 3 · 5 did not wait for room',
    'Threads you start or message, and threads picking up their own reports or finished commands, start right away. New work from agents waits for room.',
    true,
  ])
  // Over through builds and dev servers, or on a host that does not say who started what.
  expect(say({ used: 3.5, limit: 3, agents: 3, automatic: true, startedByPerson: 3 })[0]).toBe('3.5 in use · limit 3')
  expect(say({ used: 5, limit: 3, agents: 5, automatic: true })[0]).toBe('5 in use · limit 3')
})

describe('room lines', () => {
  const GB = 1024 ** 3
  it('says what holds the automatic limit, the heavy limit and what waits on remote work', () => {
    const lines = roomLines({
      limit: 3,
      automatic: true,
      reason: 'memory',
      heavyLimit: { limit: 1, reason: 'processor' },
      remote: [{ taskId: 'a', title: 'A', kind: 'ci' }],
      peaks: { agentBytes: 1.5 * GB, heavyBytes: 2 * GB, deviceBytes: 3 * GB },
    })
    expect(lines.map((line) => line.key)).toEqual(['limit', 'heavy', 'remote', 'peaks'])
    const words = (key: string) => `<${key}>`
    expect(lines[0]).toMatchObject({ text: 'Automatic · now {0} ({1})' })
    expect(roomLineValues(lines[0]!, words)).toEqual({ 0: 3, 1: '<memory>' })
    expect(roomLineValues(lines[1]!, words)).toEqual({ 0: 1, 1: '<processor busy>' })
    expect(lines[3]!.values).toEqual({ 0: '1.5', 1: '2.0' })
  })

  it("names the person's limit while the host runs fewer", () => {
    const [line] = roomLines({ limit: 3, automatic: false, reason: 'swap', chosen: 6 })
    expect(line).toMatchObject({ text: 'Your limit is {0} · now {1} ({2})', values: { 0: 6, 1: 3 } })
    expect(roomLines({ limit: 6, automatic: false, reason: 'chosen' })).toEqual([])
    expect(roomLines({ limit: 4, automatic: true })).toEqual([])
  })

  it('says when Automatic raised the limit from measured agents or lowered it under strain', () => {
    const [raised] = roomLines({
      limit: 5,
      automatic: true,
      reason: 'measured',
      moved: 'raised',
      measuredAgentBytes: 600 * 1024 ** 2,
    })
    expect(raised).toMatchObject({
      text: 'Automatic · raised to {0}: agents here measured {1} MB each',
      values: { 0: 5, 1: 600 },
    })
    const [lowered] = roomLines({ limit: 2, automatic: true, reason: 'swap', moved: 'lowered' })
    expect(lowered).toMatchObject({ text: 'Automatic · lowered to {0} ({1})' })
    expect(roomLineValues(lowered!, (key) => `<${key}>`)).toEqual({ 0: 2, 1: '<swapping>' })
  })

  it('reads how much macOS and Linux swapped out', () => {
    const stat = [
      'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
      'Anonymous pages: 100.',
      'Pages wired down: 100.',
      'Swapouts: 10.',
    ].join('\n')
    expect(parseVmStat(stat, 16 * GB)?.swapOutBytes).toBe(163840)
    const info = 'MemTotal: 1000 kB\nMemAvailable: 500 kB\nSwapTotal: 300 kB\nSwapFree: 100 kB\n'
    expect(parseMeminfo(info)?.swapOutBytes).toBe(200 * 1024)
  })
})

it("reads each process's footprint from top, past its header and marks", () => {
  const text =
    'Processes: 3 total\nPhysMem: 12G used.\n\nPID    MEM\n843    6578M+\n20270  569M \n9      1.5G-\n5*     512K\n'
  expect([...parseTopMemory(text)]).toEqual([
    [843, 6578 * 1024 ** 2],
    [20270, 569 * 1024 ** 2],
    [9, 1.5 * 1024 ** 3],
    [5, 512 * 1024],
  ])
})
