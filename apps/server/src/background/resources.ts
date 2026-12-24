import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { availableParallelism, cpus, freemem, loadavg, totalmem } from 'node:os'
import { promisify } from 'node:util'
import { automaticHeavyLimit } from '@ramu/shared/heavyCommands'
import type { LowDisk } from '@ramu/shared/storage'
import { memoryPressureLevel, parsePmset, type HostPower } from '@ramu/shared/roomLimit'
import {
  attributeProcesses,
  automaticAgentLimit,
  cpuCause,
  cpuTimes,
  cpuUsedBetween,
  idleAgents,
  isLowMemory,
  nextCpuLoad,
  otherProcesses,
  parseMeminfo,
  parseVmStat,
  parseProcessTable,
  parseTopMemory,
  type CpuCause,
  type HostMemory,
  type HostPressure,
  type CpuLoadState,
  type CpuReading,
  type CpuTimes,
  type HostResources,
  type ServiceResponsiveness,
  type HostRoom,
  type LowMemory,
  type ProcessRoot,
  type ResourceSnapshot,
  type ThreadResources,
  strainedLoad,
} from '@ramu/shared/resources'

const run = promisify(execFile)
const FRESH_MS = 2000
const LOW_CHECK_MS = 60_000
/** How often the cores' times are read; reading them costs nothing, unlike `ps`. */
const CPU_SAMPLE_MS = 10_000
/** CPU use is averaged over about this long, so one busy moment neither raises nor clears pressure. */
const CPU_WINDOW_MS = 30_000

export async function readHostMemory(platform = process.platform): Promise<HostMemory | null> {
  try {
    if (platform === 'linux') return parseMeminfo(await readFile('/proc/meminfo', 'utf8'))
    // Windows reports available physical memory directly, its standby cache included.
    if (platform === 'win32') return { totalBytes: totalmem(), availableBytes: freemem() }
    if (platform === 'darwin') {
      const { stdout } = await run('/usr/bin/vm_stat', [], { timeout: 2000 })
      return parseVmStat(stdout, totalmem())
    }
  } catch {
    // A failed reading hides the figures; it must never read as zero.
  }
  return null
}

/**
 * The system's own memory pressure level, which macOS keeps in `kern.memorystatus_vm_pressure_level` (1 normal, 2 warn,
 * 4 critical): unlike free memory it does not count caches and compressed pages as trouble. Null elsewhere.
 */
export async function readMemoryPressure(platform = process.platform): Promise<'normal' | 'warn' | 'critical' | null> {
  if (platform !== 'darwin') return null
  try {
    const { stdout } = await run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { timeout: 2000 })
    return memoryPressureLevel(String(stdout))
  } catch {
    return null
  }
}

/**
 * Whether the host runs on battery and how far it throttles its processor. macOS says both through `pmset`; Linux says
 * whether mains power is connected; elsewhere it is not read.
 */
export async function readHostPower(platform = process.platform): Promise<HostPower | null> {
  try {
    if (platform === 'darwin') {
      const [batt, therm] = await Promise.all([
        run('/usr/bin/pmset', ['-g', 'batt'], { timeout: 2000 }),
        run('/usr/bin/pmset', ['-g', 'therm'], { timeout: 2000 }),
      ])
      return parsePmset(String(batt.stdout), String(therm.stdout))
    }
    if (platform === 'linux') {
      const supplies = await readdir('/sys/class/power_supply').catch(() => [] as string[])
      let mains: boolean | null = null
      for (const supply of supplies) {
        const type = (await readFile(`/sys/class/power_supply/${supply}/type`, 'utf8').catch(() => '')).trim()
        if (type !== 'Mains') continue
        const online = (await readFile(`/sys/class/power_supply/${supply}/online`, 'utf8').catch(() => '')).trim()
        mains = (mains ?? false) || online === '1'
      }
      // A machine with no mains supply listed is a desktop or a server: never on battery.
      return mains === null ? null : { battery: !mains }
    }
  } catch {
    // An unreadable power source is not a battery.
  }
  return null
}

/**
 * Windows has no `ps`: CIM lists each process's id, parent and working set, printed in `ps`'s column order so one
 * parser reads both. It has no instant CPU share, so CPU reads 0 there.
 */
export const WINDOWS_PROCESS_SCRIPT =
  'Get-CimInstance Win32_Process | ForEach-Object { "{0} {1} {2} 0" -f $_.ProcessId, $_.ParentProcessId, [math]::Round($_.WorkingSetSize / 1024) }'

export async function readProcesses(platform = process.platform, exec = run) {
  const { stdout } =
    platform === 'win32'
      ? await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROCESS_SCRIPT], {
          timeout: 8000,
          maxBuffer: 8_000_000,
          windowsHide: true,
        })
      : await exec('/bin/ps', ['-axo', 'pid=,ppid=,rss=,pcpu='], { timeout: 3000, maxBuffer: 8_000_000 })
  return parseProcessTable(String(stdout))
}

/**
 * The process table with the memory each process really holds, for readings that show or plan by memory. macOS takes
 * it from `top`, which costs a quarter second more than `ps`; without it, and elsewhere, `ps`'s resident size stands.
 */
export async function readMemoryProcesses(platform = process.platform, exec = run) {
  if (platform !== 'darwin') return readProcesses(platform, exec)
  const [rows, top] = await Promise.all([
    readProcesses(platform, exec),
    exec('/usr/bin/top', ['-l', '1', '-stats', 'pid,mem'], { timeout: 5000, maxBuffer: 8_000_000 }).catch(() => null),
  ])
  const footprints = parseTopMemory(String(top?.stdout ?? ''))
  return rows.map((row) => ({ ...row, rssBytes: footprints.get(row.pid) ?? row.rssBytes }))
}

/** Each process's executable, on a host with `ps`: what tells a shell an agent ran a command in from its tool servers. */
export async function readPrograms(exec = run): Promise<Map<number, string>> {
  const { stdout } = await exec('/bin/ps', ['-axo', 'pid=,comm='], { timeout: 3000, maxBuffer: 8_000_000 })
  const programs = new Map<number, string>()
  for (const line of String(stdout).split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line)
    if (match) programs.set(Number(match[1]), match[2]!.trim())
  }
  return programs
}

export interface ResourceSources {
  /** Everything still running that this service started and a thread owns. */
  roots(): ProcessRoot[]
  /** Threads with no turn in progress, the only ones Ramu offers to stop as a group. */
  idleThreads(): Set<string>
  /** How long ago the thread last moved, in milliseconds. */
  idleFor?(taskId: string): number
  /** Stops these threads' agents; each starts again with its thread's next message. Returns the threads it stopped. */
  stopAgents?(taskIds: string[]): Promise<string[]>
  /** Stops the dev servers, bundlers and watchers these threads left running; the agent may start them again. */
  stopServers?(taskIds: string[]): Promise<void>
  /** Room for agents and the line waiting for it, from the line for room. */
  room?(): HostRoom
}

/** A thread idle this long has its agent stopped while the host is short of memory; one idle a moment may be read now. */
export const AUTO_STOP_IDLE_MS = 10 * 60_000
/**
 * While the processor stays saturated, a thread idle this long whose processes still use more than a core has the dev
 * servers and bundlers it left running stopped: nobody has touched it for half an hour, and it slows every other thread.
 */
export const RECLAIM_IDLE_MS = 30 * 60_000
const RECLAIM_CPU = 100
/**
 * A start waiting for memory takes it back from agents resting this long, at once rather than after two low readings:
 * each starts again with its thread's next message.
 */
export const MAKE_ROOM_IDLE_MS = 3 * 60_000

/** How long the Brief says what the host stopped on its own. */
const STOPPED_SHOWN_MS = 60 * 60_000

/** Reads on demand: `ps` runs only while someone is looking, and the once-a-minute check needs it only while low. */
export class ResourceService {
  private cached: { at: number; value: ResourceSnapshot } | null = null
  private reading: Promise<ResourceSnapshot> | null = null
  private lowChecks = 0
  private tightChecks = 0
  private cpu: CpuLoadState = { busy: false, streak: 0 }
  private load: HostResources['load']
  private cpuSamples: { at: number; times: CpuTimes }[] = []
  private cpuReading: CpuReading | null = null
  private cpuTimer?: NodeJS.Timeout
  private latest: HostResources = { memory: null, low: null, platform: process.platform, arch: process.arch }
  private stopped: LowMemory['stopped']
  private madeRoomAt = 0
  private timer?: NodeJS.Timeout

  constructor(
    private readonly sources: ResourceSources,
    private readonly readMemory: () => Promise<HostMemory | null> = readHostMemory,
    private readonly readTable: typeof readProcesses = readMemoryProcesses,
    /**
     * Load per core, averaged over the last minute: it counts every process on the host, simulators and dev servers
     * included, without running `ps`. Windows reports none, so its processor is never read as saturated.
     */
    private readonly readLoad: () => number = () => loadavg()[0]! / Math.max(1, availableParallelism()),
    private readonly cores: () => number = availableParallelism,
    /** Every core's busy and total time so far; use between two readings is real CPU use, unlike the load. */
    private readonly readCpu: () => CpuTimes = () => cpuTimes(cpus()),
    private readonly now: () => number = Date.now,
    /** Each process's executable, for naming the other apps that keep the processor busy. */
    private readonly readNames: () => Promise<Map<number, string>> = () => readPrograms(),
  ) {}

  /** Called after each check, so waiting starts and the browser's tabs follow the host's pressure. */
  checked: () => void = () => {}

  /**
   * The last minute's load average per core while the CPU is busy too, or null: the load counts processes waiting on
   * disk, so it only tightens the room for agents when the processor is really in use.
   */
  busyLoadPerCore(): number | null {
    return strainedLoad(this.cpuReading)
  }

  /** Reads the cores' times and keeps the window CPU use is averaged over. */
  sampleCpu(): void {
    const at = this.now()
    this.cpuSamples = [
      ...this.cpuSamples.filter((sample) => at - sample.at <= CPU_WINDOW_MS),
      { at, times: this.readCpu() },
    ]
  }

  /** The share of all cores in use from the oldest sample in the window to now; null until there are two. */
  private cpuUsed(): number | null {
    const first = this.cpuSamples[0]
    const last = this.cpuSamples.at(-1)
    return first && last && first !== last ? cpuUsedBetween(first.times, last.times) : null
  }

  /**
   * Low memory or a saturated processor, each over two checks in a row; null while the host has room. A saturated
   * processor clears only after two calmer checks, so a load hovering at the line neither flickers nor lets waiting
   * turns start and stop.
   */
  pressure(): HostPressure | null {
    const memory = this.lowChecks >= 2
    const cpu = this.cpu.busy
    return memory || cpu ? { memory, cpu } : null
  }

  start() {
    this.sampleCpu()
    this.cpuTimer = setInterval(() => this.sampleCpu(), CPU_SAMPLE_MS)
    this.cpuTimer.unref?.()
    void this.check()
    this.timer = setInterval(() => void this.check(), LOW_CHECK_MS)
    this.timer.unref?.()
  }

  stop() {
    clearInterval(this.timer)
    clearInterval(this.cpuTimer)
  }

  /**
   * The processes, with each thread's idleness read now: a cached reading must not offer to stop a thread that started.
   * `fresh` reads again, so what a stop freed is measured rather than remembered.
   */
  async snapshot(fresh = false): Promise<ResourceSnapshot> {
    if (fresh && !this.reading) this.cached = null
    const value =
      this.cached && Date.now() - this.cached.at < FRESH_MS
        ? this.cached.value
        : await (this.reading ??= this.read().finally(() => {
            this.reading = null
          }))
    const idle = this.sources.idleThreads()
    const room = this.sources.room?.()
    return {
      ...value,
      threads: value.threads.map((thread) => ({ ...thread, idle: idle.has(thread.taskId) })),
      ...(room ? { room } : {}),
      ...this.responsive(),
    }
  }

  private responsive(): { responsiveness?: ServiceResponsiveness } {
    const responsiveness = this.responsiveness()
    return responsiveness ? { responsiveness } : {}
  }

  /** The disk's state while it is low, from the storage measurements; reported with the memory reading. */
  lowDisk: () => LowDisk | null = () => null

  /** When the Ramu account signed this host out; reported with the memory reading, which every app already follows. */
  accountEndedAt: () => number | null = () => null

  /** With it, whether another copy of the sign-in had renewed it. */
  accountEndedByCopy: () => boolean = () => false

  /** How promptly the service has answered lately, from its loop watch. */
  responsiveness: () => ServiceResponsiveness | null = () => null

  /** What Automatic lets run now, from the limit keeper; the fixed rule stands in until it is set. */
  automaticLimits: () => { agents: number; heavyCommands: number } = () => ({
    agents: automaticAgentLimit(totalmem(), this.cores(), this.busyLoadPerCore()),
    heavyCommands: automaticHeavyLimit(availableParallelism()),
  })

  /** The person dismissed the suggestion to use Automatic; set by the host, which keeps it. */
  dismissAutomaticTip: () => void = () => {}

  /** The system's memory pressure level, where it gives one. */
  memoryLevel: () => Promise<'normal' | 'warn' | 'critical' | null> = async () => null

  /** Whether the service itself kept pausing over the last minute, from its loop watch. */
  servicePaused: () => boolean = () => false

  /**
   * The pressure that suspends the least important threads' heavy commands: the host's, and a service that keeps
   * pausing counted like a saturated processor, since the builds that hold it up are what standing still relieves.
   */
  pausePressure(): HostPressure | null {
    const pressure = this.pressure()
    if (!this.servicePaused()) return pressure
    return { memory: pressure?.memory ?? false, cpu: true, ...(pressure?.disk ? { disk: true } : {}) }
  }

  /** Test device platforms ready here, refreshed by the host now and then; reported with the memory reading. */
  testDevices: ('ios' | 'android')[] = []

  host(): HostResources {
    const pressure = this.pressure()
    const lowDisk = this.lowDisk()
    const accountEndedAt = this.accountEndedAt()
    return {
      ...this.latest,
      ...(pressure ? { pressure } : {}),
      ...(this.load ? { load: this.load } : {}),
      ...(this.cpuReading ? { cpu: { used: this.cpuReading.used, cores: this.cores() } } : {}),
      ...(this.testDevices.length ? { testDevices: this.testDevices } : {}),
      ...(lowDisk ? { lowDisk } : {}),
      ...(accountEndedAt ? { accountEndedAt, accountEndedByCopy: this.accountEndedByCopy() } : {}),
      ...this.responsive(),
      automaticAgents: this.automaticLimits().agents,
      automaticHeavyCommands: this.automaticLimits().heavyCommands,
    }
  }

  /** Low only after two checks in a row, so one busy minute does not raise a row and a badge. */
  async check(): Promise<void> {
    const memory = await this.readMemory()
    this.lowChecks = memory && isLowMemory(memory) ? this.lowChecks + 1 : 0
    const level = await this.memoryLevel().catch(() => null)
    this.tightChecks = level === 'warn' || level === 'critical' ? this.tightChecks + 1 : 0
    const perCore = this.readLoad()
    const cores = this.cores()
    // Windows reports no load average; a zero there would read as an idle processor.
    this.load = perCore > 0 ? { average: Math.round(perCore * cores * 10) / 10, cores } : undefined
    this.sampleCpu()
    const used = this.cpuUsed()
    // Without two readings of the cores yet there is nothing to judge by; the state stays as it was.
    this.cpuReading = used === null ? null : { used, loadPerCore: perCore > 0 ? perCore : null }
    if (this.cpuReading) this.cpu = nextCpuLoad(this.cpu, this.cpuReading)
    const cause = this.cpu.busy ? await this.cpuCause().catch(() => null) : null
    if (this.cpu.busy && this.sources.stopServers) {
      const { threads } = await this.snapshot().catch(() => ({ threads: [] as ResourceSnapshot['threads'] }))
      const idle = this.sources.idleThreads()
      const busy = threads
        .filter(
          (thread) =>
            idle.has(thread.taskId) &&
            thread.cpu > RECLAIM_CPU &&
            thread.items.some((item) => item.kind === 'command') &&
            (this.sources.idleFor?.(thread.taskId) ?? 0) >= RECLAIM_IDLE_MS,
        )
        .map((thread) => thread.taskId)
      if (busy.length) {
        await this.sources.stopServers(busy).catch(() => {})
        this.cached = null
      }
    }
    let low: LowMemory | null = null
    const isLow = !!memory && this.lowChecks >= 2
    // Low, or under the system's own memory pressure, for two minutes running: agents of threads idle a while are
    // stopped, as the person would from Resources. A Mac warns long before little reads as available, and resting
    // agents are what Ramu can give back without stopping work. Servers and terminals keep running, since something
    // may be using them.
    if (isLow || this.tightChecks >= 2) await this.stopRested()
    if (memory && isLow) {
      const { threads } = await this.snapshot().catch(() => ({ threads: [] as ResourceSnapshot['threads'] }))
      const idle = this.sources.idleThreads()
      const idleThreads = threads.filter((thread) => idle.has(thread.taskId))
      const stopped = this.stopped && Date.now() - this.stopped.at < STOPPED_SHOWN_MS ? this.stopped : undefined
      low = {
        availableBytes: memory.availableBytes,
        idleThreads: idleThreads.map((thread) => thread.taskId),
        idleBytes: idleThreads.reduce((sum, thread) => sum + thread.rssBytes, 0),
        ...(stopped ? { stopped } : {}),
      }
    }
    this.latest = {
      memory,
      low,
      platform: process.platform,
      arch: process.arch,
      ...(cause ? { cpuCause: cause } : {}),
      ...(cause?.thread ? { overloaded: cause.thread } : {}),
    }
    this.checked()
  }

  /**
   * What uses the busy processor, measured over every process on the host in one reading, so Ramu's part and the other
   * apps' are shares of the same total.
   */
  private async cpuCause(): Promise<CpuCause | null> {
    const [rows, programs] = await Promise.all([this.readTable(), this.readNames()])
    const roots = this.sources.roots()
    const { threads, ramuCpu } = attributeProcesses(rows, process.pid, roots)
    const others = otherProcesses(rows, process.pid, roots).map((row) => ({
      program: programs.get(row.pid) ?? '',
      cpu: row.cpu,
    }))
    return cpuCause(threads, ramuCpu, others)
  }

  private async stopRested(): Promise<void> {
    if (!this.sources.stopAgents) return
    const { threads } = await this.snapshot().catch(() => ({ threads: [] as ResourceSnapshot['threads'] }))
    const quiet = idleAgents(
      threads.filter((thread) => (this.sources.idleFor?.(thread.taskId) ?? 0) >= AUTO_STOP_IDLE_MS),
    )
    if (!quiet.taskIds.length) return
    await this.stopQuiet(threads, quiet.taskIds, Date.now())
    this.cached = null
  }

  /**
   * A start is waiting for memory: agents resting a few minutes give theirs back now, so the person's work starts
   * instead of waiting on agents nobody is using. At most once a minute.
   */
  async makeRoom(now = Date.now()): Promise<void> {
    if (!this.sources.stopAgents || now - this.madeRoomAt < 60_000) return
    this.madeRoomAt = now
    const { threads } = await this.snapshot().catch(() => ({ threads: [] as ResourceSnapshot['threads'] }))
    const quiet = idleAgents(
      threads.filter((thread) => (this.sources.idleFor?.(thread.taskId) ?? 0) >= MAKE_ROOM_IDLE_MS),
    )
    if (!quiet.taskIds.length) return
    if (await this.stopQuiet(threads, quiet.taskIds, now)) this.cached = null
  }

  /** Stops these threads' idle agents and records what really stopped; false when nothing did. */
  private async stopQuiet(threads: readonly ThreadResources[], taskIds: string[], now: number): Promise<boolean> {
    const stopped = await this.sources.stopAgents!(taskIds).catch((error: unknown) => {
      console.error('Stopping idle agents:', error)
      return [] as string[]
    })
    if (!stopped.length) return false
    const { bytes } = idleAgents(threads.filter((thread) => stopped.includes(thread.taskId)))
    this.stopped = { threads: stopped.length, bytes, at: now }
    return true
  }

  private async read(): Promise<ResourceSnapshot> {
    const [memory, rows] = await Promise.all([this.readMemory(), this.readTable()])
    const cores = availableParallelism()
    const attributed = attributeProcesses(rows, process.pid, this.sources.roots())
    const used = this.cpuUsed()
    const value = {
      memory,
      cores,
      ...attributed,
      // The meter shows the cores' measured use, the figure pressure is judged by, rather than `ps`'s own estimate.
      ...(used === null ? {} : { hostCpu: used * 100 * cores }),
    }
    this.cached = { at: Date.now(), value }
    return value
  }
}
