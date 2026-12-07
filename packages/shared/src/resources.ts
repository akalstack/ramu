// What Ramu's work uses on a host. Pure parsing and attribution, so the service stays a thin reader and tests need no `ps`.
import { processOwners, type ThreadServer } from './servers'

export interface HostMemory {
  totalBytes: number
  availableBytes: number
}

export interface ResourceItem {
  kind: 'agent' | 'terminal' | 'command' | 'device'
  id: string
  /** A name the thread already uses; never a command line. */
  name: string
  rssBytes: number
}

export interface ThreadResources {
  taskId: string
  rssBytes: number
  /** Percent of one core, summed over the thread's processes. */
  cpu: number
  items: ResourceItem[]
  /** No turn in progress: its agent can be stopped without interrupting work, and starts again with the next message. */
  idle?: boolean
}

/** The idle threads on a host and the memory their agents hold, which stopping them frees. */
export function idleAgents(threads: readonly ThreadResources[]): { taskIds: string[]; bytes: number } {
  const idle = threads.filter((thread) => thread.idle && thread.items.some((item) => item.kind === 'agent'))
  return {
    taskIds: idle.map((thread) => thread.taskId),
    bytes: idle.reduce(
      (sum, thread) =>
        sum + thread.items.filter((item) => item.kind === 'agent').reduce((total, item) => total + item.rssBytes, 0),
      0,
    ),
  }
}

export interface ResourceSnapshot {
  memory: HostMemory | null
  threads: ThreadResources[]
  /** The service and whatever it started that belongs to no thread. */
  ramuBytes: number
  /** Logical cores, so CPU reads as a share of the whole host. */
  cores?: number
  /** Every process's CPU added up, in `ps` percent (100 per busy core): the whole host, not only Ramu. */
  hostCpu?: number
  /** The service's own processes' CPU, outside any thread. */
  ramuCpu?: number
  /** Room for agents and the line waiting for it. */
  room?: HostRoom
}

/** What the Brief needs from a host that is low on memory; the idle figures are read only while it is low. */
export interface LowMemory {
  availableBytes: number
  idleThreads: string[]
  idleBytes: number
  /** What the host stopped on its own while low: the agents of threads idle a while, and the memory they held. */
  stopped?: { threads: number; bytes: number; at: number }
}

/** Why a host has no room for turns nobody started just now; each holds only after two checks in a row. */
export interface HostPressure {
  memory: boolean
  /** The processors stayed above nine tenths of their capacity. */
  cpu: boolean
}

/**
 * How many agents may run at once on Automatic: one for every 4 GB and no more than the cores, at least two and at most
 * twelve. Agents themselves use little processor, but the builds, tests and dev servers they start use a lot, so while
 * the observed load stays above the cores each half a core of extra load takes a slot away, down to two.
 */
export function automaticAgentLimit(totalBytes: number, cores = Infinity, loadPerCore?: number | null): number {
  const base = Math.min(12, Math.max(2, Math.min(Math.floor(totalBytes / (4 * 1024 ** 3)), cores)))
  if (!loadPerCore || loadPerCore <= 1) return base
  return Math.max(2, base - Math.ceil((loadPerCore - 1) * 2))
}

/**
 * What work on a host weighs against the agent limit: each agent at work and each booted test device counts one, and
 * a heavy command running, or a dev server, bundler or watcher a thread left running, counts half, since the processor
 * they keep busy is what slows every thread on the host.
 */
export const roomInUse = (counts: RoomCounts) =>
  counts.agents + counts.devices + (counts.heavyCommands + counts.servers) / 2

/** What takes room on a host for the agent limit. */
export interface RoomCounts {
  agents: number
  devices: number
  heavyCommands: number
  servers: number
}

/**
 * The host's room for agents as the line for room sees it: what takes it, the limit and whether that limit is the
 * automatic one, and the threads waiting with why, so the person sees why a thread has not started.
 */
export interface HostRoom extends RoomCounts {
  used: number
  limit: number
  automatic: boolean
  waiting: { taskId: string; title: string; position: number; why: 'agents' | 'memory' | 'processor' }[]
}

/** Load average per core above this, twice in a row, counts as a saturated processor. */
export const CPU_SATURATED = 0.9
/** Once saturated, the processor counts as free again only below this, twice in a row, so a load near the line does not flicker. */
export const CPU_CALM = 0.75

/** Whether the processor counts as saturated, and how many checks in a row have pointed the other way. */
export interface CpuLoadState {
  busy: boolean
  streak: number
}

/** The next state after one reading of load per core: busy after two readings above saturated, free after two below calm. */
export function nextCpuLoad(state: CpuLoadState, perCore: number): CpuLoadState {
  const leaving = state.busy ? perCore < CPU_CALM : perCore > CPU_SATURATED
  if (!leaving) return { busy: state.busy, streak: 0 }
  return state.streak + 1 >= 2 ? { busy: !state.busy, streak: 0 } : { busy: state.busy, streak: state.streak + 1 }
}

/** The heaviest of a host's threads by CPU or by memory, for saying what keeps a busy host busy. */
export function heaviestThreads<T extends Pick<ThreadResources, 'cpu' | 'rssBytes'>>(
  threads: readonly T[],
  by: 'cpu' | 'memory',
  count = 3,
): T[] {
  const weight = (thread: T) => (by === 'cpu' ? thread.cpu : thread.rssBytes)
  return threads
    .filter((thread) => weight(thread) > 0)
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, count)
}

export interface HostResources {
  memory: HostMemory | null
  low: LowMemory | null
  /** Set while the host is under pressure, so a person starting a turn is told and turns nobody started wait. */
  pressure?: HostPressure | null
  /** The last minute's load average and the logical cores it is shared by; absent where the platform reports none. */
  load?: { average: number; cores: number }
  /** `process.platform` and `process.arch`, reported as facts; Ramu detects no other capability. */
  platform?: string
  arch?: string
  /** What the person wrote about this host. */
  description?: string
  /** Test device platforms ready on this host. */
  testDevices?: ('ios' | 'android')[]
  /** How many agents **Agents running at once** lets run on Automatic here, from this host's memory. */
  automaticAgents?: number
  /** How many heavy commands **Heavy commands at once** lets run on Automatic here, from this host's cores. */
  automaticHeavyCommands?: number
}

export interface ProcessRow {
  pid: number
  ppid: number
  rssBytes: number
  cpu: number
}

export interface ProcessRoot {
  pid: number
  taskId: string
  item: Omit<ResourceItem, 'rssBytes'>
}

/** Rows of `ps -axo pid=,ppid=,rss=,pcpu=`; anything else is skipped rather than guessed at. */
export function parseProcessTable(text: string): ProcessRow[] {
  const rows: ProcessRow[] = []
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.,]+)\s*$/.exec(line)
    if (!match) continue
    rows.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      rssBytes: Number(match[3]) * 1024,
      cpu: Number(match[4]!.replace(',', '.')),
    })
  }
  return rows
}

/** Linux: `MemAvailable` already allows for reclaimable cache, which `MemFree` does not. */
export function parseMeminfo(text: string): HostMemory | null {
  const value = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm').exec(text)?.[1] ?? 0) * 1024
  const totalBytes = value('MemTotal')
  const availableBytes = value('MemAvailable')
  return totalBytes && availableBytes ? { totalBytes, availableBytes } : null
}

/**
 * macOS memory as Activity Monitor counts it: used is app memory (anonymous pages less purgeable ones), wired memory and
 * what the compressor occupies; cached files and free pages are available. `memory_pressure`'s free percentage is a
 * pressure gauge, not this, and read gigabytes lower than Activity Monitor shows.
 */
export function parseVmStat(text: string, totalBytes: number): HostMemory | null {
  const pageSize = Number(/page size of (\d+) bytes/.exec(text)?.[1])
  const pages = (label: string) => {
    const value = new RegExp(`^${label}:\\s+(\\d+)`, 'm').exec(text)?.[1]
    return value === undefined ? null : Number(value)
  }
  const anonymous = pages('Anonymous pages')
  const purgeable = pages('Pages purgeable') ?? 0
  const wired = pages('Pages wired down')
  const compressed = pages('Pages occupied by compressor') ?? 0
  if (!pageSize || !totalBytes || anonymous === null || wired === null) return null
  const used = (Math.max(0, anonymous - purgeable) + wired + compressed) * pageSize
  return { totalBytes, availableBytes: Math.max(0, totalBytes - Math.min(used, totalBytes)) }
}

const GB = 1024 ** 3

/** Low means under a tenth of the host, capped so a very large host is not called low with gigabytes to spare. */
export const isLowMemory = ({ totalBytes, availableBytes }: HostMemory) =>
  availableBytes < Math.min(totalBytes * 0.1, 2 * GB)

/**
 * Gives each process to one owner: roots claim their descendants in order, and whatever remains under the service is
 * Ramu's own, so nothing is counted twice and nothing the service started goes missing.
 */
export function attributeProcesses(rows: ProcessRow[], servicePid: number, roots: ProcessRoot[]) {
  const owners = processOwners(rows, roots)
  const threads = new Map<string, ThreadResources>()
  const items = new Map<ProcessRoot, ResourceItem>()
  for (const row of rows) {
    const root = owners.get(row.pid)
    if (!root) continue
    const thread = threads.get(root.taskId) ?? { taskId: root.taskId, rssBytes: 0, cpu: 0, items: [] }
    thread.rssBytes += row.rssBytes
    thread.cpu += row.cpu
    let item = items.get(root)
    if (!item) {
      item = { ...root.item, rssBytes: 0 }
      items.set(root, item)
      thread.items.push(item)
    }
    item.rssBytes += row.rssBytes
    threads.set(root.taskId, thread)
  }
  // Whatever remains under the service is Ramu's own.
  const service = processOwners(
    rows.filter((row) => !owners.has(row.pid)),
    [{ pid: servicePid, taskId: '', item: { kind: 'agent', id: '', name: '' } }],
  )
  const ramuBytes = rows.reduce((sum, row) => sum + (service.has(row.pid) ? row.rssBytes : 0), 0)
  for (const thread of threads.values()) thread.items.sort((a, b) => b.rssBytes - a.rssBytes)
  const ramuCpu = rows.reduce((sum, row) => sum + (service.has(row.pid) ? row.cpu : 0), 0)
  const hostCpu = rows.reduce((sum, row) => sum + row.cpu, 0)
  return { threads: [...threads.values()].sort((a, b) => b.rssBytes - a.rssBytes), ramuBytes, ramuCpu, hostCpu }
}

/** A thread above one full core reads as busy; instant percentages under that are mostly noise. */
export const isBusy = (thread: Pick<ThreadResources, 'cpu'>) => thread.cpu > 100

export const gigabytes = (bytes: number) => {
  const value = bytes / GB
  return value >= 10 ? value.toFixed(0) : value.toFixed(1)
}

export type ThreadActivity = 'working' | 'idle' | 'left-running'

/**
 * Whether resources belong to a project's or worktree's own panel (its terminals), not a thread. Those have no thread to
 * finish, so they are the person's open terminals, never something left behind.
 */
export const isWorkspaceContext = (taskId: string) => taskId.startsWith('project:') || taskId.startsWith('worktree:')

/** Terminals and commands still alive under finished or archived work get a label, so forgotten dev servers are found. */
export function threadActivity(
  task: { status: string; doneAt?: number | null } | undefined,
  thread: Pick<ThreadResources, 'items'> & { taskId?: string },
): ThreadActivity {
  if (task?.status === 'running' || task?.status === 'needs-input') return 'working'
  if (thread.taskId && isWorkspaceContext(thread.taskId)) return 'idle'
  const finished = !task || !!task.doneAt || task.status === 'archived'
  return finished && thread.items.some((item) => item.kind !== 'agent') ? 'left-running' : 'idle'
}

/** The method and arguments that stop one item through its usual path; the host resolves the target from its records. */
export const stopItemCall = (taskId: string, item: Pick<ResourceItem, 'kind' | 'id'>) =>
  item.kind === 'agent'
    ? (['agent.stop', item.id] as const)
    : item.kind === 'device'
      ? (['testDevices.stop', item.id] as const)
      : item.kind === 'terminal'
        ? (['term.close', item.id] as const)
        : (['term.background.stop', taskId, item.id] as const)

export interface MemoryBreakdown {
  threads: number
  ramu: number
  /** Everything else on the host: other apps and the system. */
  other: number
  free: number
}

/** The host's memory split for a bar: Ramu's threads, Ramu itself, everything else, and what is available. */
export function memoryBreakdown(memory: HostMemory, threadBytes: number, ramuBytes: number): MemoryBreakdown {
  const used = Math.max(0, memory.totalBytes - memory.availableBytes)
  // Resident sizes count shared pages more than once, so Ramu's part never exceeds what the host says is used.
  const threads = Math.min(threadBytes, used)
  const ramu = Math.min(ramuBytes, used - threads)
  return { threads, ramu, other: used - threads - ramu, free: memory.totalBytes - used }
}

export interface RamuTotalUsage {
  threadBytes: number
  ramuBytes: number
  totalBytes: number
  rawThreadBytes: number
  rawRamuBytes: number
  threadCpu: number
  ramuCpu: number
  totalCpu: number
}

/** Combined Ramu usage on a host: its app, service, threads and their servers/tools. */
export function ramuTotalUsage(
  snapshot: Pick<ResourceSnapshot, 'memory' | 'threads' | 'ramuBytes' | 'ramuCpu'>,
  app: { rssBytes?: number; cpu?: number } = {},
): RamuTotalUsage {
  const rawThreadBytes = snapshot.threads.reduce((sum, thread) => sum + thread.rssBytes, 0)
  const threadCpu = snapshot.threads.reduce((sum, thread) => sum + thread.cpu, 0)
  const rawRamuBytes = snapshot.ramuBytes + (app.rssBytes ?? 0)
  const ramuCpu = (snapshot.ramuCpu ?? 0) + (app.cpu ?? 0)
  const split = snapshot.memory ? memoryBreakdown(snapshot.memory, rawThreadBytes, rawRamuBytes) : null
  const threadBytes = split ? split.threads : rawThreadBytes
  const ramuBytes = split ? split.ramu : rawRamuBytes
  return {
    threadBytes,
    ramuBytes,
    totalBytes: threadBytes + ramuBytes,
    rawThreadBytes,
    rawRamuBytes,
    threadCpu,
    ramuCpu,
    totalCpu: threadCpu + ramuCpu,
  }
}

export interface CpuBreakdown {
  /** The bar's whole: 100 per core, since `ps` reports 100 per busy core. */
  capacity: number
  /** Everything running on the host, never less than Ramu's own share of it. */
  used: number
  threads: number
  ramu: number
  /** Other apps and the system. */
  other: number
  idle: number
}

/** The host's CPU split for a bar: Ramu's threads, Ramu itself, everything else, and what is idle. */
export function cpuBreakdown(threadCpu: number, ramuCpu: number, hostCpu: number | undefined, cores = 1): CpuBreakdown {
  const capacity = 100 * Math.max(1, cores)
  const used = Math.max(hostCpu ?? 0, threadCpu + ramuCpu)
  return {
    capacity,
    used,
    threads: threadCpu,
    ramu: ramuCpu,
    other: Math.max(0, used - threadCpu - ramuCpu),
    idle: Math.max(0, capacity - used),
  }
}

/**
 * A thread's servers split for its row: the ones a person may open, and build daemons, which only speed up the next
 * build and read as one line (one per process, whatever ports it holds), named by tool.
 */
export function threadServerGroups(servers: readonly ThreadServer[]): {
  servers: ThreadServer[]
  daemons: ThreadServer[]
  daemonNames: string[]
} {
  const daemons = [...new Map(servers.filter((server) => server.daemon).map((server) => [server.pid, server])).values()]
  return {
    servers: servers.filter((server) => !server.daemon),
    daemons,
    daemonNames: [...new Set(daemons.map((daemon) => daemon.daemon!))],
  }
}

/**
 * What a row in Resources calls a thread: its title, else copy to translate where it is shown (a project's own
 * terminals, or a thread with nothing left to name it by), else what it is still running.
 */
export function resourceThreadName(
  title: string | undefined,
  thread: Pick<ThreadResources, 'taskId' | 'items'>,
): { text: string; copy: boolean } {
  if (title) return { text: title, copy: false }
  if (isWorkspaceContext(thread.taskId)) return { text: 'Project terminal', copy: true }
  const leftover = leftoverLabel(thread)
  return leftover ? { text: leftover, copy: false } : { text: 'Untitled thread', copy: true }
}

/** Stops everything a thread holds, each item through its usual path, one at a time so a refusal stops the rest. */
export async function stopThreadResources(
  invoke: (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>,
  hostId: string,
  thread: Pick<ThreadResources, 'taskId' | 'items'>,
) {
  for (const item of thread.items) {
    const [method, ...args] = stopItemCall(thread.taskId, item)
    await invoke(hostId, method, ...args)
  }
}

/** CPU as a share of the whole host (0–1), from a percent of one core summed over processes. */
export const cpuShare = (cpu: number, cores = 1) => Math.min(1, Math.max(0, cpu / (100 * Math.max(1, cores))))

const MB = 1024 * 1024
/** A memory figure with its unit: megabytes under one gigabyte, so a small process never reads as `0.0 GB`. */
export const memorySize = (bytes: number) =>
  bytes < GB ? `${Math.max(0, Math.round(bytes / MB))} MB` : `${gigabytes(bytes)} GB`

/** CPU as a whole-host percentage, the scale the CPU bar uses, so a row and the bar always agree. */
export const cpuPercent = (cpu: number, cores = 1) => `${Math.round(cpuShare(cpu, cores) * 100)}%`

/**
 * What a thread that no longer has a title is running, by the names it uses (a dev server, a terminal), so a row left
 * behind by a deleted or unloaded thread still says what Stop would end. Null when only its agent is left.
 */
export function leftoverLabel(thread: Pick<ThreadResources, 'items'>): string | null {
  const names = [...new Set(thread.items.filter((item) => item.kind !== 'agent' && item.name).map((item) => item.name))]
  return names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : null
}

/**
 * The Brief's line under "low on memory": what the host stopped on its own, then what is still idle or how much is
 * free. Copy to translate where it is shown.
 */
export function lowMemoryDetail(low: LowMemory): { text: string; values: Record<string, string | number> }[] {
  const lines: { text: string; values: Record<string, string | number> }[] = []
  if (low.stopped)
    lines.push({
      text: 'Stopped {0} idle agents, freeing {1} GB',
      values: { 0: low.stopped.threads, 1: gigabytes(low.stopped.bytes) },
    })
  lines.push(
    low.idleThreads.length
      ? { text: '{0} idle threads use {1} GB', values: { 0: low.idleThreads.length, 1: gigabytes(low.idleBytes) } }
      : { text: '{0} GB free', values: { 0: gigabytes(low.availableBytes) } },
  )
  return lines
}
