import {
  isLowMemory,
  nextCpuLoad,
  strainedLoad,
  type CpuLoadState,
  type CpuReading,
  type HostMemory,
} from '@ramu/shared/resources'
import { diskFullLine, isCriticalDisk, type StorageDisk } from '@ramu/shared/storage'

const GB = 1024 ** 3

/** How often the host is read while something works or waits. */
export const ROOM_TICK_MS = 10_000
/**
 * What work just let through is taken to need until a reading shows what it really holds: an agent with its tool
 * servers, or an app launch, about a gigabyte, an install, build or test suite two.
 */
export const UNSEEN_BYTES = { agent: GB, app: GB, heavy: 2 * GB } as const
/** Work let through shows in the host's own figures after this long. */
const UNSEEN_MS = 2 * ROOM_TICK_MS
/** Writing this much a second out to swap means work is being pushed out of memory to make room. */
const SWAP_BYTES_PER_SECOND = 8 * 1024 ** 2
/** Swap is measured over this long, so one burst between two readings holds nothing. */
const SWAP_WINDOW_MS = 60_000
/** Memory counts as free again only this far above the line it was short at, so it does not flicker around it. */
const MEMORY_CLEAR = 1.25
/** A disk counts as having room again only this far above the line it was full at. */
const DISK_CLEAR = 1.25
/**
 * While the load is above the host's cores, or the host was short of something this recently, work goes one at a time,
 * `LOADED_SPACING_MS` apart: a whole line let in at once is what saturates a host for good.
 */
const RECOVERING_MS = 60_000
export const LOADED_SPACING_MS = 60_000

/** What work that wants to start would need. */
export interface RoomWork {
  kind: keyof typeof UNSEEN_BYTES
  /** The folder it writes to, whose disk has to have room; the disk with Ramu's data always has to. */
  folder?: string | null
}

/** What the host is short of, and the disk's name when it has one of its own. */
export type RoomShort = { why: 'memory' | 'processor' } | { why: 'disk'; disk?: string }

/** A disk work writes to. */
export interface WatchedDisk {
  /** Tells one disk from another. */
  id: string
  /** As the person knows it, such as `Drive`. */
  name?: string
  /** The disk the system is on, which needs no name while it is the only one. */
  system?: boolean
  space: StorageDisk
}

export interface RoomWatchSources {
  memory(): Promise<HostMemory | null>
  /** The system's own memory pressure where it says one (macOS): caches and compressed pages are no trouble to it. */
  memoryLevel?(): Promise<'normal' | 'warn' | 'critical' | null>
  /** The processor's use over the last half minute; null until it is known. */
  cpu(): CpuReading | null
  /** The disk that holds a folder, or null when it cannot be read. `null` asks for the one with Ramu's data. */
  disk(folder: string | null): Promise<WatchedDisk | null>
  /** The folders work is written to: where worktrees go. */
  folders(): readonly string[]
  /** Whether anything works or waits; an idle host is not read. */
  busy(): boolean
  /** A disk has just filled up: what is safe to remove goes now rather than at the next sweep. */
  diskFull?(): void
  /** Something ran short, or has room again. */
  changed?(): void
}

/**
 * Whether this host has room for one more start or heavy command right now. There is no count: work waits only while
 * memory is short, the processor is saturated or a disk it writes to is nearly full, each with some slack between
 * running short and having room again, so nothing flips on and off around a line. Work let through between two readings
 * counts for what it is likely to need, so a host with little to spare is not handed a whole line before the first of
 * it shows.
 */
export class RoomWatch {
  private memory: HostMemory | null = null
  private memoryShort = { short: false, streak: 0 }
  private cpu: CpuLoadState = { busy: false, streak: 0 }
  private load: number | null = null
  private swap: { bytes: number; at: number }[] = []
  private readonly full = new Map<string, WatchedDisk>()
  /** The disk each folder is on, from the last reading; `''` is the one with Ramu's data. */
  private readonly diskOf = new Map<string, string>()
  private unseen: { at: number; bytes: number }[] = []
  private lastTaken = -Infinity
  /** When the host was last short of memory or processor, and of which. */
  private lastShort: { at: number; why: 'memory' | 'processor' } | null = null
  private timer?: NodeJS.Timeout
  private reading = false

  constructor(
    private readonly sources: RoomWatchSources,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.tick(), ROOM_TICK_MS)
    this.timer.unref?.()
    void this.tick(true)
  }

  stop(): void {
    clearInterval(this.timer)
  }

  /** A disk work is written to that is nearly full now, for the notice about it; the one with least left first. */
  fullDisk(): WatchedDisk | null {
    return [...this.full.values()].sort((a, b) => a.space.freeBytes - b.space.freeBytes)[0] ?? null
  }

  /** What the host has too little of for this work, or null while it has room. */
  short(work?: RoomWork): RoomShort | null {
    if (this.memoryShort.short) return { why: 'memory' }
    for (const folder of ['', ...(work?.folder ? [work.folder] : [])]) {
      const disk = this.full.get(this.diskFor(folder) ?? '')
      const named = disk?.name && (!disk.system || new Set(this.diskOf.values()).size > 1)
      if (disk) return { why: 'disk', ...(named ? { disk: disk.name } : {}) }
    }
    return this.cpu.busy ? { why: 'processor' } : null
  }

  /**
   * Why this work waits a moment although nothing is short: what was let through just before it does not show in the
   * host's figures yet, or the host is loaded or has just recovered, so work goes one at a time. Null when it may go.
   */
  spaced(kind: RoomWork['kind']): 'memory' | 'processor' | null {
    const now = this.now()
    this.unseen = this.unseen.filter((work) => now - work.at < UNSEEN_MS)
    const recovering = this.lastShort && now - this.lastShort.at < RECOVERING_MS ? this.lastShort.why : null
    if ((recovering || this.loaded()) && now - this.lastTaken < LOADED_SPACING_MS) return recovering ?? 'processor'
    // The first one always goes: only what comes on top of work not measured yet has to fit beside it.
    if (!this.unseen.length) return null
    return this.spareBytes() >= UNSEEN_BYTES[kind] ? null : 'memory'
  }

  /** This work goes ahead now. */
  take(kind: RoomWork['kind']): void {
    this.lastTaken = this.now()
    this.unseen.push({ at: this.lastTaken, bytes: UNSEEN_BYTES[kind] })
  }

  /** More runnable work than cores while the processor is really in use. */
  loaded(): boolean {
    return (this.load ?? 0) > 1
  }

  /** About how many more agents fit now: none while the host is short. A paired host reads it to offer work here. */
  spare(): number {
    if (this.short() || this.spaced('agent')) return 0
    return Math.max(1, Math.min(8, Math.floor(this.spareBytes() / UNSEEN_BYTES.agent)))
  }

  /** Free memory above the line that counts as low, less what was let through and does not show yet. */
  private spareBytes(): number {
    if (!this.memory) return 0
    const taken = this.unseen.reduce((sum, work) => sum + work.bytes, 0)
    return this.memory.availableBytes - Math.min(this.memory.totalBytes * 0.1, 2 * GB) - taken
  }

  private diskFor(folder: string): string | undefined {
    const known = this.diskOf.get(folder)
    if (known !== undefined || !folder) return known
    // A folder made since the last reading is on the disk of the watched one it is in.
    const inside = [...this.diskOf.keys()].filter((path) => path && folder.startsWith(`${path}/`))
    return inside.length ? this.diskOf.get(inside.reduce((a, b) => (b.length > a.length ? b : a))) : undefined
  }

  /** One reading of the host. An idle host is not read: nothing waits on the answer. */
  async tick(force = false): Promise<void> {
    if (this.reading || (!force && !this.sources.busy() && !this.anyShort())) return
    this.reading = true
    try {
      const before = this.figures()
      const [memory, level] = await Promise.all([
        this.sources.memory().catch(() => null),
        this.sources.memoryLevel?.().catch(() => null) ?? null,
      ])
      this.memory = memory
      this.readMemory(memory, level)
      const cpu = this.sources.cpu()
      if (cpu) {
        this.cpu = nextCpuLoad(this.cpu, cpu)
        this.load = strainedLoad(cpu)
      }
      await this.readDisks()
      if (this.memoryShort.short || this.cpu.busy)
        this.lastShort = { at: this.now(), why: this.memoryShort.short ? 'memory' : 'processor' }
      if (this.figures() !== before) this.sources.changed?.()
    } finally {
      this.reading = false
    }
  }

  private anyShort(): boolean {
    return this.memoryShort.short || this.cpu.busy || this.full.size > 0
  }

  private figures(): string {
    return JSON.stringify([this.memoryShort.short, this.cpu.busy, [...this.full.keys()].sort()])
  }

  private readMemory(memory: HostMemory | null, level: 'normal' | 'warn' | 'critical' | null): void {
    // A reading that failed says nothing: what was known stands.
    if (!memory && !level) return
    const { short, streak } = this.memoryShort
    const swapping = this.swappingFast(memory)
    const low = level
      ? level !== 'normal'
      : !!memory && isLowMemory(short ? { ...memory, availableBytes: memory.availableBytes / MEMORY_CLEAR } : memory)
    const now = low || swapping
    if (now === short) this.memoryShort = { short, streak: 0 }
    // Twice in a row either way, so one reading neither holds nor lets go; the system calling it critical is enough.
    else if (level === 'critical' || streak >= 1) this.memoryShort = { short: now, streak: 0 }
    else this.memoryShort = { short, streak: streak + 1 }
  }

  private swappingFast(memory: HostMemory | null): boolean {
    if (memory?.swapOutBytes === undefined) return false
    const at = this.now()
    this.swap = [...this.swap.filter((sample) => at - sample.at <= SWAP_WINDOW_MS), { bytes: memory.swapOutBytes, at }]
    const first = this.swap[0]!
    return at > first.at && ((memory.swapOutBytes - first.bytes) * 1000) / (at - first.at) > SWAP_BYTES_PER_SECOND
  }

  private async readDisks(): Promise<void> {
    const folders = [null, ...new Set(this.sources.folders())]
    const disks = await Promise.all(folders.map((folder) => this.sources.disk(folder).catch(() => null)))
    let filled = false
    folders.forEach((folder, index) => {
      const disk = disks[index]
      if (!disk) return
      this.diskOf.set(folder ?? '', disk.id)
      const { freeBytes } = disk.space
      if (this.full.has(disk.id) && freeBytes >= diskFullLine(disk.space) * DISK_CLEAR) this.full.delete(disk.id)
      else if (this.full.has(disk.id) || isCriticalDisk(disk.space)) {
        filled ||= !this.full.has(disk.id)
        this.full.set(disk.id, disk)
      }
    })
    if (filled) this.sources.diskFull?.()
  }
}
