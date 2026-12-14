import type { HostMemory, HostPressure, ThreadResources } from '@ramu/shared/resources'
import {
  DEFAULT_PEAKS,
  LIMIT_TOP,
  commandClass,
  expectedPeak,
  growCeiling,
  heavyLimit,
  largestPeak,
  learnPeak,
  limitCeiling,
  powerCap,
  nextLimit,
  roomLimit,
  strain,
  trustedPeak,
  type LimitSignals,
  type HostPower,
  type LimitState,
  type PeakStat,
  type RoomLimit,
  type RoomPeaks,
  type RoomReading,
} from '@ramu/shared/roomLimit'

/** How often the host is read while agents work or wait. */
export const LIMIT_TICK_MS = 10_000
/** Every this many readings the processes are listed too, to learn what the work holds. */
const LEARN_EVERY = 3
/** Swap growth is measured over this long, so one burst between two readings does not cut the limit. */
const SWAP_WINDOW_MS = 60_000
/** At most this many measurements are kept, the least recently seen dropped first. */
const KEPT_PEAKS = 200

export interface RoomLimiterSources {
  memory(): Promise<HostMemory | null>
  /** The operating system's own memory pressure level where it says one (macOS); null elsewhere or when unread. */
  memoryPressure?(): Promise<'normal' | 'warn' | 'critical' | null>
  totalBytes(): number
  cores(): number
  pressure(): HostPressure | null
  /** The service's longest pause over the last minute, in milliseconds. */
  pauseMs(): number
  /** What each thread's processes hold now. */
  threads(): Promise<ThreadResources[]>
  /** Threads whose agent is at work on this host, with their project. */
  working(): { taskId: string; projectId: string }[]
  /** Something waits for room, so the host is read even while no agent works. */
  waiting(): boolean
  /** What weighs against the agent limit now. */
  inUse(): number
  /** Heavy commands running, with the thread each runs in. */
  heavy(): { id: string; taskId: string; command: string }[]
  chosenAgents(): number | null | undefined
  chosenHeavy(): number | null | undefined
  /** Whether the host runs on battery or throttles its processor; null where it cannot be read. */
  power?(): Promise<HostPower | null>
  load(): Record<string, PeakStat>
  save(peaks: Record<string, PeakStat>): void
  /** Called when a tick changes either automatic limit, so waiting commands and threads wake promptly. */
  changed?(): void
}

/** A measurement still being taken: the most seen so far of an agent at work or a command running. */
interface Open {
  key: string
  bytes: number
  since: number
}

/**
 * Keeps the automatic limits for agents and heavy commands: reads the host every few seconds while there is work,
 * learns what an agent, a heavy command and a test device were measured to hold for each project, and moves the limit
 * with how the host holds up. Limits are read far more often than the host, so `agents()` and `heavy()` answer from
 * the last reading.
 */
export class RoomLimiter {
  private peaks: Record<string, PeakStat>
  private power: HostPower | null = null
  private state: LimitState | null = null
  private strained: ReturnType<typeof strain> = null
  private swap: { bytes: number; at: number }[] = []
  private level: 'normal' | 'warn' | 'critical' | null = null
  private readonly open = new Map<string, Open>()
  private readonly lastAgentBytes = new Map<string, number>()
  private ticks = 0
  private timer?: NodeJS.Timeout
  private busy = false

  constructor(
    private readonly sources: RoomLimiterSources,
    private readonly now: () => number = Date.now,
  ) {
    this.peaks = { ...sources.load() }
  }

  start() {
    this.timer = setInterval(() => void this.tick(), LIMIT_TICK_MS)
    this.timer.unref?.()
    void this.tick(true)
  }

  stop() {
    clearInterval(this.timer)
  }

  /** What an agent, a heavy command and a device are expected to hold: the largest measured among the projects at work. */
  expected(): RoomPeaks {
    const projects = [...new Set(this.sources.working().map((thread) => thread.projectId))]
    const heavy = Object.entries(this.peaks)
      .filter(([key]) => projects.some((project) => key.startsWith(`heavy:${project}:`)))
      .map(([, stat]) => stat)
    return {
      agentBytes: largestPeak(
        projects.map((project) => this.peaks[`agent:${project}`]),
        DEFAULT_PEAKS.agentBytes,
      ),
      heavyBytes: largestPeak(heavy, DEFAULT_PEAKS.heavyBytes),
      deviceBytes: expectedPeak(this.peaks.device, DEFAULT_PEAKS.deviceBytes),
    }
  }

  /** The projects at work now, whose measurements count. */
  private projectsAtWork(): string[] {
    return [...new Set(this.sources.working().map((thread) => thread.projectId))]
  }

  private reading(): RoomReading {
    return {
      totalBytes: this.sources.totalBytes(),
      cores: this.sources.cores(),
      measuredAgentBytes: trustedPeak(this.projectsAtWork().map((project) => this.peaks[`agent:${project}`])),
    }
  }

  /** The agent limit in force and what holds it there. */
  agents(): RoomLimit {
    return this.agentsUnder(this.sources.chosenAgents())
  }

  /** What Automatic gives now, whatever the person chose. */
  automaticAgents(): RoomLimit {
    return this.agentsUnder(null)
  }

  private agentsUnder(chosen: number | null | undefined): RoomLimit {
    const reading = this.reading()
    const limit = roomLimit(
      reading,
      this.state ?? { limit: limitCeiling(reading).limit, changedAt: 0, why: null },
      chosen,
    )
    const cap = powerCap(this.power, limit.limit)
    return cap && cap.limit < limit.limit ? { limit: cap.limit, reason: cap.reason } : limit
  }

  /** The heavy-command limit in force and what holds it there. */
  heavy(): RoomLimit {
    return this.heavyUnder(this.sources.chosenHeavy())
  }

  /** What Automatic gives heavy commands now, whatever the person chose. */
  automaticHeavy(): RoomLimit {
    return this.heavyUnder(null)
  }

  private heavyUnder(chosen: number | null | undefined): RoomLimit {
    const limit = this.heavyByMemory(chosen)
    const cap = powerCap(this.power, LIMIT_TOP)
    return cap && cap.heavy < limit.limit ? { limit: cap.heavy, reason: cap.reason } : limit
  }

  private heavyByMemory(chosen: number | null | undefined): RoomLimit {
    const projects = this.projectsAtWork()
    return heavyLimit(
      {
        totalBytes: this.sources.totalBytes(),
        cores: this.sources.cores(),
        measuredHeavyBytes: trustedPeak(
          Object.entries(this.peaks)
            .filter(([key]) => projects.some((project) => key.startsWith(`heavy:${project}:`)))
            .map(([, stat]) => stat),
        ),
      },
      this.strained,
      chosen,
    )
  }

  /** Whether the last reading showed any strain, a busy processor included. */
  strainedNow(): boolean {
    return this.strained !== null
  }

  /** The measurements kept, for the resources page. */
  learned(): Record<string, PeakStat> {
    return this.peaks
  }

  private signals(memory: HostMemory | null, at: number): LimitSignals {
    let swap: number | null = null
    if (memory?.swapOutBytes !== undefined) {
      this.swap = [
        ...this.swap.filter((sample) => at - sample.at <= SWAP_WINDOW_MS),
        { bytes: memory.swapOutBytes, at },
      ]
      const first = this.swap[0]!
      if (at > first.at) swap = Math.max(0, ((memory.swapOutBytes - first.bytes) * 1000) / (at - first.at))
    }
    const pressure = this.sources.pressure()
    return {
      // The system's own level where it has one: memory that is only in use (caches, compressed pages) is not pressure.
      memory: this.level ? this.level !== 'normal' : (pressure?.memory ?? false),
      cpu: pressure?.cpu ?? false,
      swapBytesPerSecond: swap ?? 0,
      swapMeasured: swap !== null,
      level: this.level,
      pauseMs: this.sources.pauseMs(),
    }
  }

  /** One reading of the host. Idle hosts are not read: nothing is waiting on the answer. */
  async tick(force = false): Promise<void> {
    if (this.busy) return
    const working = this.sources.working()
    if (!force && !working.length && !this.sources.waiting() && !this.open.size) return
    this.busy = true
    try {
      const beforeAgents = this.agents().limit
      const beforeHeavy = this.heavy().limit
      const at = this.now()
      const memory = await this.sources.memory().catch(() => null)
      this.level = (await this.sources.memoryPressure?.().catch(() => null)) ?? null
      this.power = (await this.sources.power?.().catch(() => null)) ?? null
      const signals = this.signals(memory, at)
      this.strained = strain(signals)
      this.ticks += 1
      if (this.ticks % LEARN_EVERY === 0 || this.open.size === 0) await this.learn(at)
      const reading = this.reading()
      const ceiling = limitCeiling(reading).limit
      const state = this.state ?? { limit: ceiling, changedAt: at, why: null }
      // Calm only says the host takes one more while the slots it allows are in use, the person's own starts included.
      const growth = { stretch: growCeiling(reading) ?? ceiling, full: this.sources.inUse() >= state.limit }
      this.state = nextLimit(state, signals, ceiling, at, growth)
      if (this.agents().limit !== beforeAgents || this.heavy().limit !== beforeHeavy) this.sources.changed?.()
    } finally {
      this.busy = false
    }
  }

  private record(key: string, bytes: number) {
    if (bytes <= 0) return
    this.peaks[key] = learnPeak(this.peaks[key], bytes)
    const keys = Object.keys(this.peaks)
    // Re-inserting keeps the most recently measured last, so the oldest is the first key.
    const stat = this.peaks[key]!
    delete this.peaks[key]
    this.peaks[key] = stat
    if (keys.length > KEPT_PEAKS) delete this.peaks[keys[0]!]
    this.sources.save(this.peaks)
  }

  /** Follows each agent at work and each heavy command to its end, and records the most it held. */
  private async learn(at: number): Promise<void> {
    const working = this.sources.working()
    const heavy = this.sources.heavy()
    if (!working.length && !heavy.length && !this.open.size) return
    const threads = new Map((await this.sources.threads().catch(() => [])).map((thread) => [thread.taskId, thread]))
    const project = new Map(working.map((thread) => [thread.taskId, thread.projectId]))
    const seen = new Set<string>()
    const follow = (id: string, key: string, bytes: number) => {
      seen.add(id)
      const open = this.open.get(id)
      if (open) open.bytes = Math.max(open.bytes, bytes)
      else this.open.set(id, { key, bytes, since: at })
    }
    const heavyTasks = new Set(heavy.map((command) => command.taskId))
    for (const { taskId, projectId } of working) {
      const thread = threads.get(taskId)
      const agentBytes =
        thread?.items.filter((item) => item.kind === 'agent').reduce((sum, item) => sum + item.rssBytes, 0) ?? 0
      // A heavy command runs inside the agent's own process tree, so while one runs the agent's own size is what it
      // was before.
      if (!heavyTasks.has(taskId)) {
        this.lastAgentBytes.set(taskId, agentBytes)
        follow(`agent:${taskId}`, `agent:${projectId}`, agentBytes)
      } else seen.add(`agent:${taskId}`)
    }
    for (const command of heavy) {
      const thread = threads.get(command.taskId)
      const own = this.open.get(`agent:${command.taskId}`)?.bytes ?? this.lastAgentBytes.get(command.taskId) ?? 0
      const others = heavy.filter((other) => other.taskId === command.taskId).length
      // Several heavy commands of one thread share what the thread holds above its agent.
      const bytes = Math.max(0, ((thread?.rssBytes ?? 0) - own) / Math.max(1, others))
      follow(
        `heavy:${command.id}`,
        `heavy:${project.get(command.taskId) ?? ''}:${commandClass(command.command)}`,
        bytes,
      )
    }
    let devices = 0
    for (const thread of threads.values())
      for (const item of thread.items) if (item.kind === 'device') devices = Math.max(devices, item.rssBytes)
    if (devices > (this.peaks.device?.bytes ?? 0)) this.record('device', devices)
    for (const [id, open] of this.open) {
      if (seen.has(id)) continue
      this.open.delete(id)
      this.record(open.key, open.bytes)
      if (id.startsWith('agent:')) this.lastAgentBytes.delete(id.slice('agent:'.length))
    }
  }
}
