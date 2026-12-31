// What Ramu's work uses on a host. Pure parsing and attribution, so the service stays a thin reader and tests need no `ps`.
import { redactSecrets } from './secrets'
import type { AgentProvider } from './types/agent'
import { isFolderCtx } from './workspace/folderContext'
import { processOwners, serverUrl, type ThreadServer } from './servers'

export interface HostMemory {
  totalBytes: number
  availableBytes: number
  /**
   * Memory written out to swap so far, a figure that only grows while the host swaps: the difference between two
   * readings is how hard the host is pushing work out of memory. Absent where the platform reports none.
   */
  swapOutBytes?: number
}

export interface ResourceItem {
  kind: 'agent' | 'terminal' | 'command' | 'device'
  id: string
  /** A name the thread already uses; never a command line. */
  name: string
  /** For an agent, what it runs on, so the list shows the same logo as the thread. */
  provider?: AgentProvider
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
  /** What runs, and what waits because the host is short of something. */
  waits?: HostWaits
  /** The same from a host that still counts agents, whose own figures are left out here. */
  room?: HostWaits
  /** How promptly the service has answered lately; absent until it has measured. */
  responsiveness?: ServiceResponsiveness
}

/** A pause of the service at least this long, in milliseconds, is one a person waiting on a window notices. */
export const NOTICEABLE_PAUSE_MS = 200

/** The service answers this late often enough, in milliseconds, that the whole app feels slow. */
const SLOW_SERVICE_MS = 1000

export const isSlowService = (value: ServiceResponsiveness | undefined): boolean =>
  !!value && value.p99Ms >= SLOW_SERVICE_MS

/**
 * How late the service's main loop ran over the last minute, in milliseconds, and the share of that time it was busy
 * (0 to 1). A late loop is every window and phone of this host waiting.
 */
export interface ServiceResponsiveness {
  p50Ms: number
  p99Ms: number
  /** The longest single pause. */
  maxMs: number
  utilization: number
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
  /** A disk it writes to is nearly full, so work that would write to it waits. */
  disk?: boolean
}

/** The work under way on a host. */
export interface RunningWork {
  agents: number
  devices: number
  heavyCommands: number
  servers: number
  /** Running subagents and helpers of every thread. */
  subagents: number
}

/**
 * Why work waits: the host is low on memory, its processor is saturated or a disk the work writes to is nearly full.
 * `agents` comes only from a host that still runs a fixed number at once.
 */
export type WaitReason = 'agents' | 'memory' | 'processor' | 'disk'

/** What waits on a host and what stands still, so the person sees why and can let one go first. */
export interface HostWaits {
  running?: RunningWork
  /** The threads in line to start, first in line first. */
  waiting: {
    taskId: string
    title: string
    position: number
    why: WaitReason
    /** The full disk's name, when it has one of its own. */
    disk?: string
    since?: number
  }[]
  /** Threads whose commands the host holds suspended because it stayed short of memory; they resume by themselves. */
  paused?: { taskId: string; title: string; commands: number; why: 'memory' | 'processor'; names?: string[] }[]
  /** The providers of agents at work whose heavy commands cannot wait, by name; see `commandsHeld`. */
  unheld?: string[]
}

/** What waits on the host a snapshot is from, whichever way it says it. */
export const hostWaits = (snapshot: Pick<ResourceSnapshot, 'waits' | 'room'>): HostWaits | undefined =>
  snapshot.waits ?? snapshot.room

/** Copy keys saying why a thread's commands stand still, shared by desktop and phone. A host still on 1.1 also pauses for the processor. */
export const PAUSED_REASONS: Record<'memory' | 'processor', string> = {
  memory: 'Paused to free memory',
  processor: 'Paused while the processor is busy',
}

/** Why something waits, as a copy key with its values, shared by desktop and phone. */
export function waitReason({ why, disk }: { why: WaitReason; disk?: string }): {
  text: string
  values: Record<string, string>
} {
  if (why === 'disk')
    return disk
      ? { text: 'Waiting for space on {3}', values: { 3: disk } }
      : { text: 'Waiting for disk space', values: {} }
  const text = { agents: 'Waiting for room', memory: 'Waiting for memory', processor: 'Waiting for the processor' }
  return { text: text[why], values: {} }
}

/** The one line Resources shows while work waits: how much, and the reason the first in line has. Copy to translate. */
export function waitingLine(
  waits: HostWaits,
): { count: { text: string; values: Record<string, number> }; why: string } | null {
  const [first] = waits.waiting
  const paused = waits.paused ?? []
  const count = waits.waiting.length + paused.length
  if (!count) return null
  return {
    count: { text: count === 1 ? '1 thread waits' : '{0} threads wait', values: { 0: count } },
    why: { agents: 'no room yet', memory: 'low on memory', processor: 'processor busy', disk: 'disk almost full' }[
      first?.why ?? paused[0]!.why
    ],
  }
}

/** CPU in use across all cores above this share, twice in a row, counts as a saturated processor. */
export const CPU_SATURATED = 0.9
/** Once saturated, the processor counts as free again only below this share, twice in a row, so use near the line does not flicker. */
export const CPU_CALM = 0.75
/**
 * Load average per core above this counts towards a saturated processor, but only while CPU use is above
 * {@link CPU_CALM} too: the load counts processes waiting on disk, so on its own it reads an idle Mac as busy.
 */
export const LOAD_BUSY = 1.5

/** What one check reads of the processor: the share of all cores in use over the last short window, and the load. */
export interface CpuReading {
  /** 0 to 1: the share of every core's time spent working, averaged over the last half minute or so. */
  used: number
  /** The last minute's load average per core, or null where the platform reports none. */
  loadPerCore: number | null
}

/** Busy CPU, or CPU nearly busy with more runnable work queued than the cores take. */
const cpuHigh = ({ used, loadPerCore }: CpuReading) =>
  used > CPU_SATURATED || (used > CPU_CALM && (loadPerCore ?? 0) > LOAD_BUSY)

/**
 * The load average per core as a sign of strain, or null while the CPU itself is not busy: processes waiting on disk
 * raise the load without using the processor, and must not shrink the room for agents.
 */
export const strainedLoad = (reading: CpuReading | null): number | null =>
  reading && reading.used >= CPU_CALM ? reading.loadPerCore : null

/** Every core's busy and total time added up, as `os.cpus()` reports them, for working out use between two readings. */
export interface CpuTimes {
  busy: number
  total: number
}

export function cpuTimes(
  cpus: readonly { times: Record<'user' | 'nice' | 'sys' | 'idle' | 'irq', number> }[],
): CpuTimes {
  let busy = 0
  let total = 0
  for (const { times } of cpus) {
    const all = times.user + times.nice + times.sys + times.idle + times.irq
    busy += all - times.idle
    total += all
  }
  return { busy, total }
}

/** The share of all cores in use between two readings, or null when no time passed between them. */
export function cpuUsedBetween(earlier: CpuTimes, later: CpuTimes): number | null {
  const total = later.total - earlier.total
  if (total <= 0) return null
  return Math.min(1, Math.max(0, (later.busy - earlier.busy) / total))
}

/** Whether the processor counts as saturated, and how many checks in a row have pointed the other way. */
export interface CpuLoadState {
  busy: boolean
  streak: number
}

/**
 * The next state after one reading: busy after two readings of high CPU use (or nearly high with a heavy load), free
 * after two with use below calm, whatever the load says.
 */
export function nextCpuLoad(state: CpuLoadState, reading: CpuReading): CpuLoadState {
  const leaving = state.busy ? reading.used < CPU_CALM : cpuHigh(reading)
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
  /** The share of all cores in use (0 to 1) over the last half minute, as the Resources page's CPU meter shows it. */
  cpu?: { used: number; cores: number }
  /** `process.platform` and `process.arch`, reported as facts; Ramu detects no other capability. */
  platform?: string
  arch?: string
  /** Test device platforms ready on this host. */
  testDevices?: ('ios' | 'android')[]
  /** Set while the host's disk is low, for Needs you. */
  lowDisk?: import('./storage').LowDisk | null
  /** When the Ramu account signed this host out, until it is signed in again, for Needs you. */
  accountEndedAt?: number | null
  /** With it, whether that was because another copy of the sign-in had renewed it. */
  accountEndedByCopy?: boolean
  /** Chat apps and logins the person had working here that are signed out, for Needs you. */
  signIns?: import('./hostAsks').HostSignIn[]
  /** Devices and hosts waiting to be let in, for Needs you. */
  pairAsks?: import('./hostAsks').HostPairAsk[]
  responsiveness?: ServiceResponsiveness
  /**
   * Set while the processor stays busy and one of Ramu's threads is what keeps it busy. Devices that know
   * {@link HostResources.cpuCause} read that; this stays for those that do not, which would blame the thread whatever
   * else ran.
   */
  overloaded?: HostOverload | null
  /** Set while the processor stays busy: what uses it, Ramu's work or other apps. */
  cpuCause?: CpuCause | null
}

/** A thread that keeps a host's processor busy (`cpu` in `ps` percent, 100 per core). */
export interface HostOverload {
  taskId: string
  cpu: number
  /** What it runs, so **Stop** ends each as the Resources page does. */
  items: ThreadResources['items']
}

/**
 * What keeps a busy processor busy, from every process on the host: one of Ramu's threads, other apps, or both. Ramu
 * can only stop its own work, so a thread is named, and **Stop** offered, only when stopping it would relieve the host.
 */
export interface CpuCause {
  kind: 'thread' | 'apps' | 'mixed'
  /** Ramu's part of the CPU in use, in percent: every thread, agent and child process, and the service itself. */
  ramu: number
  /** The other apps using the most, at most {@link CPU_CAUSE_APPS}, busiest first; helper processes count as their app. */
  apps: string[]
  /** The thread to name, set only when `kind` is `thread`. */
  thread?: HostOverload
}

/** A thread is the cause when it uses at least this share of the CPU in use and more than any other app. */
export const CPU_CAUSE_THREAD = 0.5
/** Below this share of the CPU in use, Ramu's work is not what overloads the host: other apps are. */
export const CPU_CAUSE_RAMU = 0.25
/** An app is named only with at least this share of the CPU in use, so a line never lists bystanders. */
export const CPU_CAUSE_APP = 0.05
export const CPU_CAUSE_APPS = 2

/**
 * The app a process belongs to, from its executable as `ps` prints it: the outermost `.app` bundle on macOS, so
 * `OrbStack Helper` and `vmware-vmx` read as OrbStack and VMware Fusion, and otherwise the executable's own name.
 */
export function appName(program: string): string {
  const bundle = /([^/]+)\.app(?:\/|$)/.exec(program)
  return bundle ? bundle[1]! : program.slice(program.lastIndexOf('/') + 1)
}

/**
 * Splits the CPU in use between Ramu and everything else and applies the rule above. `others` are the processes Ramu
 * did not start, by executable. Null when nothing measurable is in use, as on Windows, where `ps` reports no CPU.
 */
export function cpuCause(
  threads: readonly Pick<ThreadResources, 'taskId' | 'cpu' | 'items'>[],
  ramuCpu: number,
  others: readonly { program: string; cpu: number }[],
): CpuCause | null {
  const byApp = new Map<string, number>()
  let own = ramuCpu
  for (const { program, cpu } of others) {
    const name = appName(program)
    // Ramu's windows run outside the service, yet they are Ramu and must not be listed as another app.
    if (name === 'Ramu') own += cpu
    else byApp.set(name, (byApp.get(name) ?? 0) + cpu)
  }
  const threadCpu = threads.reduce((sum, thread) => sum + thread.cpu, 0)
  const otherCpu = [...byApp.values()].reduce((sum, cpu) => sum + cpu, 0)
  const total = threadCpu + own + otherCpu
  if (total <= 0) return null
  const ranked = [...byApp].sort((a, b) => b[1] - a[1])
  const apps = ranked
    .filter(([name, cpu]) => name && cpu >= total * CPU_CAUSE_APP)
    .slice(0, CPU_CAUSE_APPS)
    .map(([name]) => name)
  const ramu = Math.round(((threadCpu + own) / total) * 100)
  const heaviest = threads.reduce<(typeof threads)[number] | undefined>(
    (top, thread) => (thread.cpu > (top?.cpu ?? 0) ? thread : top),
    undefined,
  )
  if (heaviest && heaviest.cpu >= total * CPU_CAUSE_THREAD && heaviest.cpu > (ranked[0]?.[1] ?? 0))
    return {
      kind: 'thread',
      ramu,
      apps,
      thread: { taskId: heaviest.taskId, cpu: Math.round(heaviest.cpu), items: heaviest.items },
    }
  return { kind: threadCpu + own < total * CPU_CAUSE_RAMU ? 'apps' : 'mixed', ramu, apps }
}

/**
 * What a host reports about its busy processor, whichever form it speaks: a host that only names a thread is read as
 * blaming that thread, as it always did.
 */
export const hostCpuCause = (
  resources: Pick<HostResources, 'cpuCause' | 'overloaded'> | null | undefined,
): CpuCause | null =>
  resources?.cpuCause ??
  (resources?.overloaded ? { kind: 'thread', ramu: 100, apps: [], thread: resources.overloaded } : null)

/**
 * The line under "is overloaded", as copy to translate where it is shown: the thread by name when it is the cause,
 * the other apps when Ramu's part is small, and both parts in percent when neither alone explains it.
 */
export function cpuCauseDetail(
  cause: CpuCause,
  threadTitle: string,
): { text: string; values: Record<string, string | number> } {
  const names = cause.apps.join(', ')
  if (cause.kind === 'thread') return { text: '{0} is using the most CPU', values: { 0: threadTitle } }
  if (cause.kind === 'apps')
    return names
      ? { text: 'Other apps are using most of the CPU ({0})', values: { 0: names } }
      : { text: 'Other apps are using most of the CPU', values: {} }
  const values = { 0: cause.ramu, 1: 100 - cause.ramu, 2: names }
  return names
    ? { text: 'Ramu uses {0}% of the CPU in use, other apps {1}% ({2})', values }
    : { text: 'Ramu uses {0}% of the CPU in use, other apps {1}%', values }
}

/** The processes neither a thread nor the service owns: everything else running on the host. */
export function otherProcesses(rows: ProcessRow[], servicePid: number, roots: ProcessRoot[]): ProcessRow[] {
  const owners = processOwners(rows, [
    ...roots,
    { pid: servicePid, taskId: '', item: { kind: 'agent', id: '', name: '' } },
  ])
  return rows.filter((row) => !owners.has(row.pid))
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

const TOP_UNITS = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }

/**
 * Rows of `top -l 1 -stats pid,mem` on macOS: each process's footprint, the figure Activity Monitor shows. `ps` only
 * counts what is resident, leaving out what the system compressed or swapped out: about half of a resting agent.
 */
export function parseTopMemory(text: string): Map<number, number> {
  const bytes = new Map<number, number>()
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\*?\s+([\d.]+)([BKMGT])[+-]?\s*$/.exec(line)
    if (match) bytes.set(Number(match[1]), Math.round(Number(match[2]) * TOP_UNITS[match[3] as keyof typeof TOP_UNITS]))
  }
  return bytes
}

/** Linux: `MemAvailable` already allows for reclaimable cache, which `MemFree` does not. */
export function parseMeminfo(text: string): HostMemory | null {
  const value = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm').exec(text)?.[1] ?? 0) * 1024
  const totalBytes = value('MemTotal')
  const availableBytes = value('MemAvailable')
  if (!totalBytes || !availableBytes) return null
  // Linux counts swap in use rather than written; growth between two readings still means it is swapping out.
  const swapTotal = value('SwapTotal')
  return { totalBytes, availableBytes, ...(swapTotal ? { swapOutBytes: swapTotal - value('SwapFree') } : {}) }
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
  const swapouts = pages('Swapouts')
  return {
    totalBytes,
    availableBytes: Math.max(0, totalBytes - Math.min(used, totalBytes)),
    ...(swapouts === null ? {} : { swapOutBytes: swapouts * pageSize }),
  }
}

const GB = 1024 ** 3

/** macOS's `kern.memorystatus_vm_pressure_level`: 1 normal, 2 warn, 4 critical; null for anything else. */
export function memoryPressureLevel(text: string): 'normal' | 'warn' | 'critical' | null {
  const level = Number(text.trim())
  return level === 1 ? 'normal' : level === 2 ? 'warn' : level === 4 ? 'critical' : null
}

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
export const isWorkspaceContext = (taskId: string) =>
  taskId.startsWith('project:') || taskId.startsWith('worktree:') || isFolderCtx(taskId)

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
  if (isWorkspaceContext(thread.taskId)) return { text: 'Repository terminal', copy: true }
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

/**
 * A process or agent name as an agent may read it: environment assignments in front of a command (`TOKEN=… npm run
 * dev`) dropped and anything else that looks like a credential redacted, so a name never carries a secret.
 */
export function agentSafeName(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word))
  return redactSecrets(words.join(' ')).slice(0, 80) || 'process'
}

/** What a waiting start needs before it goes, in the words agents read. */
export function roomNeeded(
  wait: { why: WaitReason; disk?: string },
  host: {
    memory?: HostMemory | null
    load?: { average: number; cores: number }
    cpu?: { used: number; cores: number }
  },
): string {
  if (wait.why === 'agents') return 'a working thread to finish'
  if (wait.why === 'memory') {
    if (!host.memory) return 'more free memory; stopping idle agents frees it'
    const threshold = Math.min(host.memory.totalBytes * 0.1, 2 * GB)
    const short = threshold - host.memory.availableBytes
    if (short <= 0) return 'the system to report less memory pressure; stopping idle agents helps'
    return `about ${memorySize(Math.max(short, 64 * MB))} more free memory (${memorySize(host.memory.availableBytes)} is free, under ${memorySize(threshold)} counts as low); stopping idle agents frees it`
  }
  if (wait.why === 'disk')
    return `more free space on ${wait.disk ?? 'its disk'}: storage_status lists what Ramu holds and storage_free removes what is safe`
  const after = 'a start held only by it goes anyway after 5 minutes when the person asked for it, 20 otherwise'
  if (!host.cpu) return `the processor to calm down; ${after}`
  // The same figure as the Resources page's CPU meter, so what the agent reads matches what the person sees.
  const load = host.load ? `, load ${host.load.average}` : ''
  return `the processor to calm down: CPU ${Math.round(host.cpu.used * 100)}% of ${host.cpu.cores} cores in use${load}, under ${Math.round(CPU_CALM * 100)}% counts as calm; ${after}`
}

/** What a caller may see of one thread: its title and project, or null to count it only among the others. */
export interface ReportedThread {
  title: string
  project?: string
  activity: ThreadActivity
}

export interface ResourceReportInput {
  host: string
  current: boolean
  snapshot: ResourceSnapshot
  pressure?: HostPressure | null
  load?: { average: number; cores: number }
  servers: readonly ThreadServer[]
  describe(taskId: string): ReportedThread | null
  /** Every thread's processes and servers, not only the heaviest few. */
  detail?: boolean
  /** Only this thread, with its processes and servers. */
  threadId?: string
}

/** How many threads a summary names, heaviest first; the rest are on request. */
const SUMMARY_THREADS = 5

/**
 * One host's resources as an agent reads them: compact figures first (memory, CPU, what runs and what waits, Ramu's
 * total, idle agents), then the heaviest threads, and each thread's processes and servers only when asked. Threads the
 * caller may not see are added up as `otherThreads`, never named. Names are made safe with `agentSafeName`; no command
 * line or environment is read here.
 */
export function resourceReport(input: ResourceReportInput) {
  const { snapshot } = input
  const cores = snapshot.cores ?? input.load?.cores ?? 1
  const memory = snapshot.memory
  const totals = ramuTotalUsage(snapshot)
  const cpu = cpuBreakdown(totals.threadCpu, totals.ramuCpu, snapshot.hostCpu, cores)
  const seen = snapshot.threads.flatMap((thread) => {
    const about = input.describe(thread.taskId)
    return about ? [{ thread, about }] : []
  })
  const hidden = snapshot.threads.filter((thread) => !seen.some((entry) => entry.thread === thread))
  const idle = idleAgents(seen.map((entry) => entry.thread))
  const chosen = input.threadId
    ? seen.filter((entry) => entry.thread.taskId === input.threadId)
    : input.detail
      ? seen
      : seen.slice(0, SUMMARY_THREADS)
  const full = !!input.detail || !!input.threadId
  const threads = chosen.map(({ thread, about }) => {
    const { servers, daemons } = threadServerGroups(input.servers.filter((server) => server.taskId === thread.taskId))
    return {
      threadId: thread.taskId,
      title: about.title,
      ...(about.project ? { project: about.project } : {}),
      activity: about.activity,
      memory: memorySize(thread.rssBytes),
      cpu: cpuPercent(thread.cpu, cores),
      ...(thread.idle ? { idle: true } : {}),
      ...(full
        ? {
            processes: thread.items.map((item) => ({
              kind: item.kind,
              id: item.id,
              name: item.kind === 'agent' ? 'agent' : agentSafeName(item.name),
              memory: memorySize(item.rssBytes),
            })),
            servers: servers.map((server) => ({
              pid: server.pid,
              port: server.port,
              process: agentSafeName(server.process),
              ...(server.web ? { url: serverUrl(server) } : {}),
              ...(server.orphaned ? { orphaned: true } : {}),
            })),
            ...(daemons.length
              ? { buildTools: daemons.map((daemon) => ({ pid: daemon.pid, name: daemon.daemon! })) }
              : {}),
          }
        : {
            processes: thread.items.length,
            ...(servers.length ? { servers: servers.length } : {}),
          }),
    }
  })
  const waits = hostWaits(snapshot)
  const waiting = waits?.waiting.filter((entry) => input.describe(entry.taskId)) ?? []
  return {
    host: input.host,
    ...(input.current ? { current: true } : {}),
    memory: memory
      ? {
          used: memorySize(memory.totalBytes - memory.availableBytes),
          total: memorySize(memory.totalBytes),
          free: memorySize(memory.availableBytes),
          ...(isLowMemory(memory) ? { low: true } : {}),
        }
      : null,
    cpu: {
      used: cpuPercent(cpu.used, cores),
      cores,
      ...(input.load ? { load: input.load.average } : {}),
      ...(input.pressure?.cpu ? { saturated: true } : {}),
    },
    ...(waits
      ? {
          room: {
            ...(waits.running
              ? {
                  running: {
                    agents: waits.running.agents,
                    subagents: waits.running.subagents,
                    testDevices: waits.running.devices,
                    heavyCommands: waits.running.heavyCommands,
                    devServers: waits.running.servers,
                  },
                }
              : {}),
            ...(waits.unheld?.length ? { commandsNotHeld: waits.unheld } : {}),
            ...(waits.paused?.length
              ? {
                  pausedUnderPressure: waits.paused.map((entry) => ({
                    threadId: entry.taskId,
                    title: entry.title,
                    commands: entry.commands,
                    ...(entry.names ? { names: entry.names } : {}),
                    why: entry.why,
                  })),
                }
              : {}),
            waiting: waiting.map((entry) => ({
              threadId: entry.taskId,
              title: entry.title,
              position: entry.position,
              why: entry.why,
              needs: roomNeeded(entry, {
                memory,
                ...(input.load ? { load: input.load } : {}),
                cpu: { used: cpuShare(cpu.used, cores), cores },
              }),
            })),
            ...(waits.waiting.length > waiting.length ? { otherWaiting: waits.waiting.length - waiting.length } : {}),
          },
        }
      : {}),
    ramu: {
      memory: memorySize(totals.totalBytes),
      cpu: cpuPercent(totals.totalCpu, cores),
      threads: memorySize(totals.threadBytes),
      service: memorySize(totals.ramuBytes),
      ...(snapshot.responsiveness
        ? {
            slowestAnswers: `${Math.round(snapshot.responsiveness.p99Ms)} ms`,
            busiestPause: `${Math.round(snapshot.responsiveness.maxMs)} ms`,
          }
        : {}),
    },
    idleAgents: { count: idle.taskIds.length, memory: memorySize(idle.bytes), threadIds: idle.taskIds },
    threads,
    ...(!full && seen.length > chosen.length ? { moreThreads: seen.length - chosen.length } : {}),
    ...(hidden.length
      ? {
          otherThreads: {
            count: hidden.length,
            memory: memorySize(hidden.reduce((sum, thread) => sum + thread.rssBytes, 0)),
            cpu: cpuPercent(
              hidden.reduce((sum, thread) => sum + thread.cpu, 0),
              cores,
            ),
          },
        }
      : {}),
  }
}

export type ResourceReport = ReturnType<typeof resourceReport>

let lastThread = ''
/**
 * Resources starts on the host of the thread opened last in this app session, on the desktop and the phone, and on the
 * device's own default before one was: this computer on the desktop, the browsing host on the phone.
 */
export const noteThreadHost = (hostId: string) => {
  lastThread = hostId
}
export const lastThreadHost = (): string | undefined => lastThread || undefined
