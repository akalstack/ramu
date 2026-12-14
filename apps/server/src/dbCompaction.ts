// Gives the profile's free pages back to the disk without holding the service. A profile made since incremental vacuum
// was turned on returns them in small steps while nothing else is happening; an older one is converted once, by the
// VACUUM that switches the mode, while the service stops and nothing waits on it.
import type { DatabaseSync } from 'node:sqlite'

/** Pages one step returns (4 KB each). On a copy of a 1 GB profile a 256-page step took 15 ms (48 ms at most). */
const STEP_PAGES = 128
/** How long one round of steps may hold the service before it lets other work run. */
const ROUND_MS = 30
/** How often an idle service looks for free pages; a round that left some looks again sooner. */
const CHECK_MS = 60_000
const AGAIN_MS = 1_000
/** Below this much free space a stop does not spend a VACUUM on converting an older profile. */
const CONVERT_FREE_BYTES = 32 * 1024 * 1024
/**
 * Above this much live data the VACUUM could outlast the time a restart gives the service to stop (it took 1.4 s for
 * 160 MB on a copy of a real profile), so such a profile keeps reusing its free pages instead of shrinking.
 */
const CONVERT_MAX_LIVE_BYTES = 640 * 1024 * 1024

const pragma = (db: DatabaseSync, name: string) =>
  Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0])

/** Whether the profile returns free pages in steps (`auto_vacuum = INCREMENTAL`). */
export function returnsPagesInSteps(db: DatabaseSync): boolean {
  return pragma(db, 'auto_vacuum') === 2
}

/** Returns up to `pages` free pages to the disk; the number still free afterwards. */
function returnFreePages(db: DatabaseSync, pages = STEP_PAGES): number {
  if (!returnsPagesInSteps(db)) return 0
  db.exec(`PRAGMA incremental_vacuum(${Math.max(1, Math.floor(pages))})`)
  return pragma(db, 'freelist_count')
}

/**
 * At a stop, after every other connection closed: switches an older profile that has space to give back to incremental
 * vacuum, which only a VACUUM can do. Returns whether it ran. A stop killed half-way leaves the profile as it was.
 */
export function convertAtStop(db: DatabaseSync): boolean {
  if (returnsPagesInSteps(db)) return false
  const pageSize = pragma(db, 'page_size'),
    free = pragma(db, 'freelist_count') * pageSize,
    live = pragma(db, 'page_count') * pageSize - free
  if (free < CONVERT_FREE_BYTES || live > CONVERT_MAX_LIVE_BYTES) return false
  db.exec('PRAGMA auto_vacuum = INCREMENTAL; VACUUM')
  return true
}

/** Returns free pages in rounds of small steps whenever `idle` says nothing else is running. */
export class FreePageReturner {
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  constructor(
    private readonly db: DatabaseSync,
    private readonly idle: () => boolean,
  ) {}
  start(): void {
    this.schedule(CHECK_MS)
  }
  stop(): void {
    this.stopped = true
    clearTimeout(this.timer)
  }
  /** One round; exposed for tests. Returns the pages still free, or null when it did not run. */
  round(): number | null {
    if (this.stopped || !this.idle() || !returnsPagesInSteps(this.db)) return null
    const started = performance.now()
    let left = pragma(this.db, 'freelist_count')
    while (left > 0 && performance.now() - started < ROUND_MS) left = returnFreePages(this.db)
    return left
  }
  private schedule(ms: number): void {
    if (this.stopped) return
    this.timer = setTimeout(() => {
      let left: number | null = null
      try {
        left = this.round()
      } catch (error) {
        // A busy or closing profile: the next check tries again.
        console.error('Could not return free database pages:', error)
      }
      this.schedule(left ? AGAIN_MS : CHECK_MS)
    }, ms)
    this.timer.unref?.()
  }
}
