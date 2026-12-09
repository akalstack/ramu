import { freemem } from 'node:os'
import { readHostMemory } from '../background/resources'

/** A parked provider process that can be handed to one helper, or closed. */
export interface Spare {
  close(): void
}

/** A parked spare is let go after this long unused. */
export const SPARE_IDLE_MS = 5 * 60_000
/**
 * No spare is kept while the host has less memory than this available: a parked CLI holds a few hundred megabytes,
 * which a 16 GB host under load needs for the threads actually working.
 */
export const SPARE_MEMORY_FLOOR = 2 * 1024 ** 3
/** How often a parked spare checks the host still has room for it. */
const PRESSURE_CHECK_MS = 30_000

/** Available memory as the host reports it (macOS counts its reclaimable cache), else what Node reads as free. */
async function availableMemory(): Promise<number> {
  return (await readHostMemory())?.availableBytes ?? freemem()
}

export interface WarmSparesOptions {
  /** The person's setting; off lets every spare go and parks none. */
  enabled(): boolean
  availableMemory?(): Promise<number>
  idleMs?: number
  memoryFloor?: number
}

/**
 * At most one idle, already started helper process per provider, handed whole to the next helper whose launch matches
 * it exactly. The key carries everything a spare was started with that a claim cannot change (login, environment,
 * folder, tools, hooks), so a spare never serves another account, project or host. Taking a spare removes it, so two
 * helpers never share one.
 */
export class WarmSpares<T extends Spare> {
  private readonly parked = new Map<string, { key: string; spare: T; idle: NodeJS.Timeout }>()
  private readonly warming = new Set<string>()
  private pressure: NodeJS.Timeout | undefined
  private released = false

  constructor(private readonly options: WarmSparesOptions) {}

  /** The provider's spare when it was started for exactly this key; it is no longer parked afterwards. */
  take(provider: string, key: string): T | null {
    const entry = this.parked.get(provider)
    if (!entry || entry.key !== key || !this.options.enabled()) return null
    this.parked.delete(provider)
    clearTimeout(entry.idle)
    this.stopPressureChecks()
    return entry.spare
  }

  has(provider: string): boolean {
    return this.parked.has(provider)
  }

  /**
   * Starts a spare for the next helper on this provider unless one is parked or starting already, the setting is off or
   * the host is short of memory. Resolves once it is parked or let go.
   */
  async fill(provider: string, key: string, start: () => Promise<T>): Promise<void> {
    if (this.released || !this.options.enabled() || this.warming.has(provider)) return
    if (this.parked.get(provider)?.key === key) return
    if (!(await this.roomy())) return
    this.warming.add(provider)
    let spare: T
    try {
      spare = await start()
    } catch {
      return
    } finally {
      this.warming.delete(provider)
    }
    if (this.released || !this.options.enabled() || !(await this.roomy())) {
      spare.close()
      return
    }
    // One per provider: the newest launch is the likeliest to match the next helper.
    this.release(provider)
    const idle = setTimeout(() => this.release(provider), this.options.idleMs ?? SPARE_IDLE_MS)
    idle.unref?.()
    this.parked.set(provider, { key, spare, idle })
    this.startPressureChecks()
  }

  /** Lets the provider's spare go, or every spare. */
  release(provider?: string): void {
    for (const [name, entry] of [...this.parked])
      if (!provider || name === provider) {
        this.parked.delete(name)
        clearTimeout(entry.idle)
        try {
          entry.spare.close()
        } catch {
          // A spare that already exited has nothing left to close.
        }
      }
    if (!this.parked.size) this.stopPressureChecks()
  }

  /** The service is stopping: every spare goes and none is parked again. */
  close(): void {
    this.released = true
    this.release()
  }

  /** Lets every spare go when the setting was turned off or the host ran short of memory. */
  async check(): Promise<void> {
    if (!this.parked.size) return
    if (!this.options.enabled() || !(await this.roomy())) this.release()
  }

  private async roomy(): Promise<boolean> {
    try {
      return (
        (await (this.options.availableMemory ?? availableMemory)()) >= (this.options.memoryFloor ?? SPARE_MEMORY_FLOOR)
      )
    } catch {
      return false
    }
  }

  private startPressureChecks(): void {
    if (this.pressure) return
    this.pressure = setInterval(() => void this.check(), PRESSURE_CHECK_MS)
    this.pressure.unref?.()
  }

  private stopPressureChecks(): void {
    if (this.parked.size || !this.pressure) return
    clearInterval(this.pressure)
    this.pressure = undefined
  }
}
