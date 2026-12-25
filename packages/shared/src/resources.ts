// What Ramu's work uses on a host. Pure parsing and attribution, so the service stays a thin reader and tests need no `ps`.
import { redactSecrets } from './secrets'
import type { AgentProvider } from './types/agent'
import { processOwners, serverUrl, type ThreadServer } from './servers'
import { LIMIT_REASONS } from './roomLimit'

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
  /** Room for agents and the line waiting for it. */
  room?: HostRoom
  /** How promptly the service has answered lately; absent until it has measured. */
  responsiveness?: ServiceResponsiveness
}

/** A pause of the service at least this long, in milliseconds, is one a person waiting on a window notices. */
export const NOTICEABLE_PAUSE_MS = 200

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
  /** The disk is nearly full, so work nobody asked for just now waits. */
  disk?: boolean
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
 * they keep busy is what slows every thread on the host. A subagent counts half too, whether it runs inside its thread's
 * process (the provider's own) or in one of its own (a Ramu helper): that process is small beside the commands agents
 * run, and heavy ones count by themselves.
 */
export const roomInUse = (counts: RoomCounts) =>
  counts.agents + counts.devices + (counts.heavyCommands + counts.servers + (counts.subagents ?? 0)) / 2

/** What takes room on a host for the agent limit. */
export interface RoomCounts {
  agents: number
  devices: number
  heavyCommands: number
  servers: number
  /** Running subagents and helpers of every thread. Absent from a host that does not count them. */
  subagents?: number
}

/**
 * The host's room for agents as the line for room sees it: what takes it, the limit and whether that limit is the
 * automatic one, and the threads waiting with why, so the person sees why a thread has not started.
 */
export interface HostRoom extends RoomCounts {
  used: number
  limit: number
  automatic: boolean
  /**
   * How many of the agents at work the person started themselves or pushed through with Start now: those never wait
   * for room, so they are why more can run than the limit. Absent from a host that does not report it.
   */
  startedByPerson?: number
  /** App and browser launches agents started: how many run of how many may, and how many wait their turn. */
  apps?: { running: number; limit: number; waiting: number }
  /** The providers of agents at work whose heavy commands do not wait for room, by name; see `commandsHeld`. */
  unheld?: string[]
  /** What holds the limit where it is, and the person's own limit while the host runs fewer than that. */
  reason?: import('./roomLimit').LimitReason
  chosen?: number
  /** Whether Automatic now runs more than the host's size allows, from measured agents, or fewer, from strain. */
  moved?: 'raised' | 'lowered'
  /** What one agent here was measured to hold, in bytes, while that is what raised the limit. */
  measuredAgentBytes?: number
  /**
   * The person chose a limit and keeps pushing past it with Start now on a calm host: Automatic would allow this many
   * now. Shown once until dismissed; the person's limit stays as it is.
   */
  suggestAutomatic?: { automatic: number }
  /** How many heavy commands may run at once now, and what holds that. */
  heavyLimit?: { limit: number; reason: import('./roomLimit').LimitReason }
  /** Threads whose turn only waits on work elsewhere (CI, a cloud build): they hold no agent slot. */
  remote?: { taskId: string; title: string; kind: import('./heavyCommands').RemoteKind; since?: number }[]
  /** What an agent, a heavy command and a test device were measured to hold here, in bytes, which the limit plans with. */
  peaks?: import('./roomLimit').RoomPeaks
  /** Threads whose heavy commands the host holds suspended because it stayed under pressure; they resume by themselves. */
  paused?: { taskId: string; title: string; commands: number; why: 'memory' | 'processor' }[]
  waiting: {
    taskId: string
    title: string
    position: number
    why: 'agents' | 'memory' | 'processor' | 'disk'
    since?: number
  }[]
}

/** Copy keys naming why a thread waits for room on a host, shared by desktop and phone. */
/** Copy keys saying why a thread's heavy commands stand still, shared by desktop and phone. */
export const PAUSED_REASONS: Record<'memory' | 'processor', string> = {
  memory: 'Paused · low on memory',
  processor: 'Paused · processor busy',
}

export const ROOM_WAIT_REASONS: Record<HostRoom['waiting'][number]['why'], string> = {
  agents: 'Every agent slot is in use',
  memory: 'The host is low on memory',
  processor: 'The processor is busy, so waiting threads start one at a time',
  disk: 'The disk is nearly full',
}

/** Room figures scaled for a meter: agents and devices count one each, the rest half. */
export function roomBreakdown(
  room: Pick<HostRoom, 'used' | 'limit' | 'agents' | 'devices' | 'heavyCommands' | 'servers' | 'subagents'>,
) {
  return {
    used: Math.round(room.used * 10) / 10,
    total: Math.max(room.limit, room.used),
    agents: room.agents,
    devices: room.devices,
    heavy: room.heavyCommands / 2,
    servers: room.servers / 2,
    subagents: (room.subagents ?? 0) / 2,
  }
}

/**
 * The room meter's headline and the line under it, as copy keys with their values. While more runs than the limit it
 * says how many agents run, the limit and how many of them the person started, since a bare "8.5 of 3" reads as the
 * limit not working.
 */
export function roomSummary(room: Pick<HostRoom, 'used' | 'limit' | 'agents' | 'automatic' | 'startedByPerson'>): {
  headline: string
  note: string
  values: Record<number, string | number>
  over: boolean
} {
  const values = { 0: Math.round(room.used * 10) / 10, 1: room.limit, 2: room.agents, 3: room.startedByPerson ?? 0 }
  const chosen = room.automatic ? 'The host sets this limit from its memory, cores and load.' : 'You chose this limit.'
  if (room.used <= room.limit) return { headline: '{0} of {1}', note: chosen, values, over: false }
  if (room.agents > room.limit && values[3] > 0)
    return {
      headline: '{2} agents running · limit {1} · {3} did not wait for room',
      note: 'Threads you start or message, and threads picking up their own reports or finished commands, start right away. New work from agents waits for room.',
      values,
      over: true,
    }
  return {
    headline: '{0} in use · limit {1}',
    note: 'Nothing running is stopped when the limit drops, and builds and dev servers count as half an agent. New work from agents waits for room.',
    values,
    over: true,
  }
}

/** One line under the room meter: a copy key, its values, and which of those are copy keys themselves. */
export interface RoomLine {
  key: 'limit' | 'heavy' | 'remote' | 'peaks'
  text: string
  values: Record<number, string | number>
  /** The value slots holding a copy key, to translate before filling in. */
  keys?: number[]
}

/**
 * What the room meter says under its bar about limits that move by themselves: the agent limit now and what holds it
 * ("Automatic · now 3 (memory)"), the same for heavy commands, how many threads wait on remote work without taking
 * room, and what the host plans for an agent and a heavy command from what it measured. Empty from a host that does
 * not report these.
 */
export function roomLines(
  room: Pick<
    HostRoom,
    'limit' | 'automatic' | 'reason' | 'chosen' | 'heavyLimit' | 'remote' | 'peaks' | 'moved' | 'measuredAgentBytes'
  >,
): RoomLine[] {
  const lines: RoomLine[] = []
  if (room.reason && room.reason !== 'chosen')
    lines.push(
      room.chosen !== undefined
        ? {
            key: 'limit',
            text: 'Your limit is {0} · now {1} ({2})',
            values: { 0: room.chosen, 1: room.limit, 2: LIMIT_REASONS[room.reason] },
            keys: [2],
          }
        : room.moved === 'raised' && room.measuredAgentBytes
          ? {
              key: 'limit',
              text: 'Automatic · raised to {0}: agents here measured {1} MB each',
              values: { 0: room.limit, 1: Math.round(room.measuredAgentBytes / 1024 ** 2) },
            }
          : room.moved === 'lowered'
            ? {
                key: 'limit',
                text: 'Automatic · lowered to {0} ({1})',
                values: { 0: room.limit, 1: LIMIT_REASONS[room.reason] },
                keys: [1],
              }
            : {
                key: 'limit',
                text: 'Automatic · now {0} ({1})',
                values: { 0: room.limit, 1: LIMIT_REASONS[room.reason] },
                keys: [1],
              },
    )
  if (room.heavyLimit)
    lines.push({
      key: 'heavy',
      text: 'Builds and tests: {0} at once ({1})',
      values: { 0: room.heavyLimit.limit, 1: LIMIT_REASONS[room.heavyLimit.reason] },
      keys: [1],
    })
  if (room.remote?.length)
    lines.push({
      key: 'remote',
      text: 'Waiting on CI or a cloud build, taking no room: {0}',
      values: { 0: room.remote.length },
    })
  if (room.peaks)
    lines.push({
      key: 'peaks',
      text: 'Plans for {0} GB an agent and {1} GB a build or test run, from what ran here.',
      values: { 0: gigabytes(room.peaks.agentBytes), 1: gigabytes(room.peaks.heavyBytes) },
    })
  return lines
}

/** A room line's values with the copy keys among them translated. */
export function roomLineValues(line: RoomLine, translate: (key: string) => string): Record<number, string | number> {
  const values = { ...line.values }
  for (const slot of line.keys ?? []) values[slot] = translate(String(values[slot]))
  return values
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
  /** How many agents **Agents running at once** lets run on Automatic here, from this host's memory. */
  automaticAgents?: number
  /** How many heavy commands **Heavy commands at once** lets run on Automatic here, from this host's cores. */
  automaticHeavyCommands?: number
  /** Set while the host's disk is low, for Needs you. */
  lowDisk?: import('./storage').LowDisk | null
  /** When the Ramu account signed this host out, until it is signed in again, for Needs you. */
  accountEndedAt?: number | null
  /** With it, whether that was because another copy of the sign-in had renewed it. */
  accountEndedByCopy?: boolean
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

/**
 * How much room a start waiting in line needs before it goes, in the words agents read: agent slots for a full host,
 * free memory for a low one, a lower load for a busy processor, free disk space for a nearly full disk. `running` and `limit` are the line's own figures.
 */
export function roomNeeded(
  wait: { why: 'agents' | 'memory' | 'processor' | 'disk'; position: number; running: number; limit: number },
  host: {
    memory?: HostMemory | null
    load?: { average: number; cores: number }
    cpu?: { used: number; cores: number }
  },
): string {
  if (wait.why === 'agents') {
    const slots = Math.max(1, Math.ceil(wait.running - wait.limit + wait.position))
    return `room for ${slots} more agent${slots === 1 ? '' : 's'} (${wait.running} of ${wait.limit} run): a working thread finishing or a test device stopping frees one, a dev server or heavy command stopping frees half`
  }
  if (wait.why === 'memory') {
    if (!host.memory) return 'more free memory; stopping idle agents frees it'
    const threshold = Math.min(host.memory.totalBytes * 0.1, 2 * GB)
    const short = Math.max(0, threshold - host.memory.availableBytes)
    return `about ${memorySize(Math.max(short, 64 * MB))} more free memory (${memorySize(host.memory.availableBytes)} is free, under ${memorySize(threshold)} counts as low); stopping idle agents frees it`
  }
  if (wait.why === 'disk')
    return 'more free disk space: storage_status lists what Ramu holds and storage_free removes what is safe'
  const after = 'a start held only by it goes after waiting 20 minutes'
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
 * One host's resources as an agent reads them: compact figures first (memory, CPU, room and who waits for it, Ramu's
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
    const servers = input.servers.filter((server) => server.taskId === thread.taskId)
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
              ...(server.daemon ? { daemon: server.daemon } : server.web ? { url: serverUrl(server) } : {}),
              ...(server.orphaned ? { orphaned: true } : {}),
            })),
          }
        : {
            processes: thread.items.length,
            ...(servers.length ? { servers: servers.length } : {}),
          }),
    }
  })
  const room = snapshot.room
  const waiting = room?.waiting.filter((entry) => input.describe(entry.taskId)) ?? []
  const running = room ? Math.floor(room.used) : 0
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
    ...(room
      ? {
          room: {
            used: room.used,
            limit: room.limit,
            automatic: room.automatic,
            // Why the limit stands where it does, so an agent can say why it moved.
            ...(room.reason ? { limitReason: LIMIT_REASONS[room.reason] } : {}),
            ...(room.moved ? { limitMoved: room.moved } : {}),
            ...(room.startedByPerson !== undefined ? { startedByPerson: room.startedByPerson } : {}),
            ...(room.unheld?.length ? { commandsNotHeld: room.unheld } : {}),
            ...(room.apps ? { appLaunches: room.apps } : {}),
            takenBy: {
              agents: room.agents,
              testDevices: room.devices,
              heavyCommands: room.heavyCommands,
              devServers: room.servers,
            },
            ...(room.paused?.length
              ? {
                  pausedUnderPressure: room.paused.map((entry) => ({
                    threadId: entry.taskId,
                    title: entry.title,
                    commands: entry.commands,
                    why: entry.why,
                  })),
                }
              : {}),
            waiting: waiting.map((entry) => ({
              threadId: entry.taskId,
              title: entry.title,
              position: entry.position,
              why: entry.why,
              needs: roomNeeded(
                { why: entry.why, position: entry.position, running, limit: room.limit },
                {
                  memory,
                  ...(input.load ? { load: input.load } : {}),
                  cpu: { used: cpuShare(cpu.used, cores), cores },
                },
              ),
            })),
            ...(room.waiting.length > waiting.length ? { otherWaiting: room.waiting.length - waiting.length } : {}),
          },
        }
      : {}),
    ramu: {
      memory: memorySize(totals.totalBytes),
      cpu: cpuPercent(totals.totalCpu, cores),
      threads: memorySize(totals.threadBytes),
      service: memorySize(totals.ramuBytes),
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
