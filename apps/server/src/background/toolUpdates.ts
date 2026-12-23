// Tools Ramu installs under its own folder and keeps current without a Ramu release: Open Computer Use, and Simlock with
// agent-device. When to look, what to offer, waiting until a tool is free, and never retrying a release that failed are
// the same for each; how a release is checked and put in place is the tool's own.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ToolUpdate } from '@ramu/shared/api'
import { offeredVersion, recordSeen, settlesAt, UPDATE_WAIT_MS, type SeenVersions } from '@ramu/shared/updates'
import { newerVersion } from '@ramu/shared/version'

const FIRST_CHECK_MS = 30_000
const CHECK_MS = 6 * 60 * 60_000
/** How soon a ready update looks again whether the tool is free. */
const IDLE_CHECK_MS = 60_000

/** What the registry says: every stable version with the integrity of its package, and the one it calls latest. */
export interface ToolReleases {
  latest: string
  integrity: Record<string, string>
}

export function parseReleases(text: string, name: string): ToolReleases {
  const raw = JSON.parse(text) as {
    'dist-tags'?: { latest?: unknown }
    versions?: Record<string, { deprecated?: unknown; dist?: { integrity?: unknown } }>
  }
  const latest = raw['dist-tags']?.latest
  if (typeof latest !== 'string') throw new Error(`npm did not name the latest ${name} release.`)
  const integrity: Record<string, string> = {}
  for (const [version, entry] of Object.entries(raw.versions ?? {}))
    if (/^\d+\.\d+\.\d+$/.test(version) && !entry.deprecated && typeof entry.dist?.integrity === 'string')
      integrity[version] = entry.dist.integrity
  return { latest, integrity }
}

/** The newest release this Ramu `supports`, and a newer major one that waits for a Ramu release, if any. */
export function pickRelease(
  { latest, integrity }: ToolReleases,
  supports: (version: string) => boolean,
  tested: string,
): { version: string | null; held: string | null } {
  // Never past what the publisher calls latest: a later number can be one they took back.
  const usable = Object.keys(integrity).filter((version) => supports(version) && !newerVersion(version, latest))
  const version = usable.reduce<string | null>((best, next) => (!best || newerVersion(next, best) ? next : best), null)
  const held = !supports(latest) && newerVersion(latest, tested) ? latest : null
  return { version, held }
}

/** Whether an installed package is the one npm published, by the integrity npm wrote when it installed it. */
export function matchesPublished(dir: string, name: string, integrity: string): boolean {
  const lock = JSON.parse(readFileSync(join(dir, 'node_modules/.package-lock.json'), 'utf8')) as {
    packages?: Record<string, { integrity?: string }>
  }
  return lock.packages?.[`node_modules/${name}`]?.integrity === integrity
}

/** The release in use and the one it replaced, kept to go back to. */
export interface ActiveRelease {
  version: string
  previous?: string
}

/** A failure that says nothing about the release, such as the tool being taken meanwhile: it is tried again later. */
export class TryLater extends Error {}

/** A release that cannot be used, found while it was installed: it is not tried again by itself. */
export class BadRelease extends Error {}

/** One tool, as far as its updates go. */
export interface ManagedTool {
  name: string
  /** The release this Ramu was checked with. */
  tested: string
  runsHere(): boolean
  supports(version: string): boolean
  releases(): Promise<ToolReleases>
  pick(releases: ToolReleases): { version: string | null; held: string | null }
  /** How long a new release waits before it is offered; a day when absent. */
  waitMs?(version: string): number
  installation(): Pick<ToolUpdate, 'installedVersion' | 'supportedVersion' | 'updateAvailable' | 'managed'>
  /** The release Ramu installed and runs; null for a custom path, someone else's copy, or none. */
  current(): string | null
  active(): ActiveRelease | null
  setActive(active: ActiveRelease): void
  installed(version: string): boolean
  versions(): string[]
  install(version: string): Promise<unknown>
  /** Throws why an installed release cannot be used; resolves with what the person would have to approve again. */
  verify(version: string, integrity: string, current: string): Promise<string | null>
  /** Puts a release in place. Throws with the one before still in use; resolves with false when that is in use. */
  swap(next: ActiveRelease, back: boolean): Promise<boolean>
  remove(version: string): Promise<void>
}

export interface ToolUpdatesHost {
  read(): Saved
  write(saved: Saved): void
  /** The person's switch beside the tool. */
  automatic(): boolean
  /** The same choices the provider CLIs follow: look for new versions at all, and let a new one wait a day. */
  checks(): boolean
  waits(): boolean
  /** Why the tool cannot be interrupted now, or null. */
  busy(): Promise<string | null>
  changed(): void
}

interface Saved {
  releases?: ToolReleases
  seen?: SeenVersions
  /** A release that is not tried again by itself, and why. */
  failed?: { version: string; reason: string }
  /** A release that is fine but would ask the person for something again, so they choose when. */
  approval?: { version: string; reason: string }
  /** The last attempt that failed before the release itself could be judged, such as no network. */
  error?: string
}

/** Keeps a tool Ramu installed itself current without a Ramu release. A copy the person chose is never touched. */
export class ToolUpdates {
  private timer: ReturnType<typeof setTimeout> | undefined
  private closed = false
  private working: Promise<void> | null = null
  private phase: ToolUpdate['phase']
  /** True for the seconds in which the running release is replaced. */
  swapping = false

  constructor(
    protected readonly tool: ManagedTool,
    private readonly host: ToolUpdatesHost,
    private readonly idleCheckMs = IDLE_CHECK_MS,
  ) {}

  /** The first look comes soon after a start and then on the provider CLIs' schedule. */
  start(delay = FIRST_CHECK_MS): void {
    clearTimeout(this.timer)
    if (this.closed || !this.tool.runsHere()) return
    this.timer = setTimeout(() => void this.scheduled(), delay)
    this.timer.unref?.()
  }

  close(): void {
    this.closed = true
    clearTimeout(this.timer)
  }

  private async scheduled(): Promise<void> {
    if (this.tool.current() && (this.host.checks() || this.host.automatic())) {
      await this.check().catch(() => {})
      if (this.host.automatic()) await this.update(false).catch(() => {})
    }
    this.start(CHECK_MS)
  }

  private save(change: Partial<Saved>): void {
    this.host.write({ ...this.host.read(), ...change })
    this.host.changed()
  }

  async check(): Promise<void> {
    const releases = await this.tool.releases()
    const { version } = this.tool.pick(releases)
    this.save({ releases, ...(version ? { seen: recordSeen(this.host.read().seen ?? {}, version) } : {}) })
  }

  private readonly waitMs = (version: string) => this.tool.waitMs?.(version) ?? UPDATE_WAIT_MS

  /** The release to move to: the newest that has waited, or the one this Ramu was checked with, whichever is newer. */
  private target(wait: boolean): string {
    const { releases, seen = {} } = this.host.read()
    const newest = releases ? this.tool.pick(releases).version : null
    const offered = newest && offeredVersion(seen, newest, { wait, pins: true, waitMs: this.waitMs })
    // Looked at again, since this Ramu may support less than the one that saw the release.
    return offered && this.tool.supports(offered) && newerVersion(offered, this.tool.tested)
      ? offered
      : this.tool.tested
  }

  status(): ToolUpdate {
    const base = this.tool.installation()
    const current = this.tool.current()
    if (!base.managed || !current)
      return { ...base, ...(current || base.managed ? { automatic: this.host.automatic() } : {}) }
    const saved = this.host.read()
    const version = this.target(this.host.waits())
    const newest = this.target(false)
    const waitsUntil = newerVersion(newest, version) && saved.seen?.[newest]
    const available = newerVersion(version, current)
    const held = saved.releases ? this.tool.pick(saved.releases).held : null
    const note = (entry?: { version: string; reason: string }) =>
      entry && available && entry.version === version ? entry.reason : undefined
    const previous = this.tool.active()?.previous
    return {
      ...base,
      supportedVersion: available ? version : current,
      updateAvailable: available,
      automatic: this.host.automatic(),
      ...(this.phase ? { phase: this.phase } : {}),
      ...(previous && this.tool.installed(previous) ? { previousVersion: previous } : {}),
      ...(waitsUntil ? { waitingVersion: newest, waitingUntil: settlesAt(waitsUntil, this.waitMs(newest)) } : {}),
      ...(held ? { heldVersion: held } : {}),
      ...(note(saved.approval) ? { approval: note(saved.approval) } : {}),
      ...(note(saved.failed) || (available && saved.error) ? { problem: note(saved.failed) ?? saved.error } : {}),
    }
  }

  /**
   * Moves to the newest release this Ramu may use. By itself it waits until nobody uses the tool, and leaves alone a
   * release that failed or needs the person; when the person asks, it says at once why it cannot.
   */
  async update(byPerson: boolean): Promise<void> {
    if (this.working) {
      if (!byPerson) return
      if (this.phase !== 'waiting') throw new Error(`${this.tool.name} is already updating.`)
      throw new Error((await this.host.busy()) ?? `${this.tool.name} is already updating.`)
    }
    this.working = this.move(byPerson).finally(() => {
      this.working = null
      this.show(undefined)
    })
    return this.working
  }

  private show(phase: ToolUpdate['phase']): void {
    if (this.phase === phase) return
    this.phase = phase
    this.host.changed()
  }

  private async move(byPerson: boolean): Promise<void> {
    const from = this.tool.current()
    if (!from) return
    // The person's own Update takes the newest one at once, as for a provider CLI.
    const version = this.target(!byPerson && this.host.waits())
    if (!newerVersion(version, from)) return
    const saved = this.host.read()
    if (!byPerson && [saved.failed?.version, saved.approval?.version].includes(version)) return
    if (byPerson) await this.refuseWhenBusy()
    this.show('installing')
    // Says which release runs before another one is beside it, so an update cut short leaves this one in use.
    this.tool.setActive({ ...this.tool.active(), version: from })
    let integrity = saved.releases?.integrity[version]
    try {
      if (!integrity) {
        await this.check()
        integrity = this.host.read().releases?.integrity[version]
      }
      if (!integrity) throw new Error(`npm does not list ${this.tool.name} ${version}.`)
      await this.tool.install(version)
    } catch (error) {
      if (error instanceof BadRelease) return await this.reject(version, error)
      // No network or no npm says nothing about the release, so the next check tries it again.
      this.save({ error: error instanceof Error ? error.message : String(error) })
      await this.discard(version)
      throw error
    }
    let approval: string | null
    try {
      if (!(await this.untilIdle(byPerson))) return await this.discard(version)
      this.show('installing')
      approval = await this.tool.verify(version, integrity, from)
    } catch (error) {
      return await this.reject(version, error)
    }
    if (approval && !byPerson) {
      this.save({ approval: { version, reason: approval }, error: undefined })
      return this.discard(version)
    }
    try {
      do {
        if (!(await this.untilIdle(byPerson))) return await this.discard(version)
        this.show('installing')
      } while (!(await this.swap({ version, previous: from }, false, byPerson)))
    } catch (error) {
      return await this.reject(version, error)
    }
    this.save({ failed: undefined, approval: undefined, error: undefined })
    await this.prune()
  }

  private async reject(version: string, error: unknown): Promise<never> {
    // It ends a sentence in Settings, which has its own full stop.
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\.$/, '')
    this.save(error instanceof TryLater ? { error: reason } : { failed: { version, reason }, error: undefined })
    await this.discard(version)
    throw new Error(`${this.tool.name} ${version} was not used: ${reason}.`)
  }

  private async refuseWhenBusy(): Promise<void> {
    const busy = await this.host.busy()
    if (busy) throw new Error(busy)
  }

  /** Waits for a moment nobody uses the tool; false when the person turned automatic updates off meanwhile. */
  private async untilIdle(byPerson: boolean): Promise<boolean> {
    for (;;) {
      if (this.closed) return false
      if (!this.tool.current() || (!byPerson && !this.host.automatic())) return false
      if (!(await this.host.busy())) return true
      if (byPerson) return this.refuseWhenBusy().then(() => true)
      await this.waitForNextLook()
    }
  }

  private waitForNextLook(): Promise<void> {
    this.show('waiting')
    return new Promise((resolve) => setTimeout(resolve, this.idleCheckMs).unref?.())
  }

  /** Runs `next` from now on, or throws why it cannot with the release before still in use; false while that is in use. */
  private async swap(next: ActiveRelease, back: boolean, byPerson: boolean): Promise<boolean> {
    this.swapping = true
    try {
      const moved = await this.tool.swap(next, back)
      if (!moved && byPerson) throw new TryLater(`${this.tool.name} is in use. Try again once it is free`)
      // Someone took it in the moment between, so the next look waits like any other.
      if (!moved) await this.waitForNextLook()
      return moved
    } finally {
      this.swapping = false
    }
  }

  /** Goes back to the release before this one, and does not move to this one again by itself. */
  async rollBack(): Promise<void> {
    if (this.working || this.swapping) throw new Error(`Wait for the ${this.tool.name} update to finish.`)
    const from = this.tool.current()
    const previous = this.tool.active()?.previous
    if (!from || !previous || !this.tool.installed(previous))
      throw new Error('There is no earlier version to go back to.')
    await this.refuseWhenBusy()
    try {
      await this.swap({ version: previous, previous: from }, true, true)
    } catch (error) {
      if (error instanceof TryLater) throw error
      throw new Error(`${this.tool.name} ${previous} did not start, so ${from} stays in use.`, { cause: error })
    }
    this.save({ failed: { version: from, reason: 'you went back to the version before it' }, error: undefined })
  }

  private async discard(version: string): Promise<void> {
    const active = this.tool.active()
    if (version !== active?.version && version !== active?.previous) await this.tool.remove(version)
  }

  /** Keeps the release in use and the one before it. */
  private async prune(): Promise<void> {
    for (const version of this.tool.versions()) await this.discard(version)
  }
}
