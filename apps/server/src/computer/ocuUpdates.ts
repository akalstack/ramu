import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { ComputerAppUpdate } from '@ramu/shared/api'
import { offeredVersion, recordSeen, settlesAt, type SeenVersions } from '@ramu/shared/updates'
import { newerVersion } from '@ramu/shared/version'
import { officialText } from '../providers/providers'
import {
  LOCKED_USE_STATUS,
  OCU_VERSION,
  activeOcu,
  connectOcu,
  installOcu,
  managedDir,
  managedOcu,
  managedVersions,
  ocuExecutable,
  ocuPermissions,
  ocuUpdateStatus,
  parseApps,
  setActiveOcu,
  supportedOcu,
} from './ocu'

const PACKAGE = 'open-computer-use'
const REGISTRY = `https://registry.npmjs.org/${PACKAGE}`
const FIRST_CHECK_MS = 30_000
const CHECK_MS = 6 * 60 * 60_000
/** How soon a ready update looks again whether the computer is free. */
const IDLE_CHECK_MS = 60_000

/** What the registry says: every stable version with the integrity of its package, and the one it calls latest. */
export interface OcuReleases {
  latest: string
  integrity: Record<string, string>
}

export function parseReleases(text: string): OcuReleases {
  const raw = JSON.parse(text) as {
    'dist-tags'?: { latest?: unknown }
    versions?: Record<string, { deprecated?: unknown; dist?: { integrity?: unknown } }>
  }
  const latest = raw['dist-tags']?.latest
  if (typeof latest !== 'string') throw new Error('npm did not name the latest Open Computer Use release.')
  const integrity: Record<string, string> = {}
  for (const [version, entry] of Object.entries(raw.versions ?? {}))
    if (/^\d+\.\d+\.\d+$/.test(version) && !entry.deprecated && typeof entry.dist?.integrity === 'string')
      integrity[version] = entry.dist.integrity
  return { latest, integrity }
}

/** The newest release this Ramu may use, and a newer major one that waits for a Ramu release, if any. */
export function pickRelease({ latest, integrity }: OcuReleases): { version: string | null; held: string | null } {
  // Never past what the publisher calls latest: a later number can be one they took back.
  const usable = Object.keys(integrity).filter((version) => supportedOcu(version) && !newerVersion(version, latest))
  const version = usable.reduce<string | null>((best, next) => (!best || newerVersion(next, best) ? next : best), null)
  const held = !supportedOcu(latest) && newerVersion(latest, OCU_VERSION) ? latest : null
  return { version, held }
}

/** The tools Ramu calls and every argument it sends; a release without one of them cannot be used. */
const NEEDED: Record<string, string[]> = {
  list_apps: [],
  list_windows: ['app'],
  get_app_state: ['app', 'window_id', 'max_tree_nodes'],
  click: ['app', 'x', 'y', 'mouse_button', 'click_count', 'click_method'],
  type_text: ['app', 'text', 'key_method'],
  press_key: ['app', 'key', 'key_method'],
  scroll: ['app', 'element_index', 'direction', 'pages'],
  drag: ['app', 'from_x', 'from_y', 'to_x', 'to_y'],
}

export interface OcuTool {
  name: string
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] }
}

/** What is missing from a release's tools for Ramu, or null when they fit. */
export function toolProblem(tools: OcuTool[]): string | null {
  for (const [name, args] of Object.entries(NEEDED)) {
    const tool = tools.find((entry) => entry.name === name)
    if (!tool) return `it no longer has the ${name} tool`
    const missing = args.find((arg) => !(arg in (tool.inputSchema?.properties ?? {})))
    if (missing) return `its ${name} tool no longer takes ${missing}`
    const added = (tool.inputSchema?.required ?? []).find((arg) => !args.includes(arg))
    if (added) return `its ${name} tool now needs ${added}`
  }
  return null
}

type Output = { stdout: string; stderr: string }
type Run = (file: string, args: string[], env?: Record<string, string>) => Promise<Output>
const execute: Run = (file, args, env) =>
  new Promise((resolve, reject) =>
    execFile(
      file,
      args,
      { timeout: 60_000, maxBuffer: 1024 * 1024, encoding: 'utf8', env: { ...process.env, ...env } },
      (error, stdout, stderr) =>
        error ? reject(new Error(stderr.trim() || error.message)) : resolve({ stdout, stderr }),
    ),
  )

/** Keeps a release being checked apart from the one in use: its helper would otherwise replace the running one. */
const CHECK_ENV = { OPEN_COMPUTER_USE_AGENT_SOCKET_NAMESPACE: 'ramu-update-check' }
const packageOf = (version: string) => join(managedDir(version), 'node_modules', PACKAGE)
const appOf = (version: string) => join(packageOf(version), 'dist/Open Computer Use.app')

/** The identity macOS ties permissions and the lock screen approval to. */
async function signer(version: string, run: Run): Promise<{ id: string; team: string }> {
  const { stderr } = await run('/usr/bin/codesign', ['-dv', appOf(version)])
  const id = /^Identifier=([\w.-]+)$/m.exec(stderr)?.[1]
  const team = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(stderr)?.[1]
  if (!id || !team) throw new Error('The installed Open Computer Use has no signing team to compare with.')
  return { id, team }
}

async function lockedUse(executable: string, run: Run) {
  try {
    const raw = JSON.parse((await run(executable, LOCKED_USE_STATUS, CHECK_ENV)).stdout) as Record<string, unknown>
    return { on: raw.enabled === true && raw.clientApproved === true, ready: raw.available === true }
  } catch {
    return { on: false, ready: false }
  }
}

/**
 * Checks an installed release before it is used: its package and signature, that it starts with the tools Ramu needs,
 * and one read that changes nothing. Throws why it cannot be used; resolves with what macOS would ask for again.
 */
export async function verifyRelease(
  version: string,
  integrity: string,
  current: string,
  run: Run = execute,
  connect: typeof connectOcu = connectOcu,
): Promise<string | null> {
  const lock = JSON.parse(readFileSync(join(managedDir(version), 'node_modules/.package-lock.json'), 'utf8')) as {
    packages?: Record<string, { integrity?: string }>
  }
  if (lock.packages?.[`node_modules/${PACKAGE}`]?.integrity !== integrity)
    throw new Error('its package does not match what npm published')
  const { id, team } = await signer(current, run)
  await run('/usr/bin/codesign', [
    '--verify',
    '--deep',
    '--strict',
    `-R=notarized and anchor apple generic and certificate leaf[subject.OU] = "${team}" and identifier "${id}"`,
    appOf(version),
  ]).catch(() => {
    throw new Error('it is not signed and notarized by the same developer')
  })
  const executable = join(managedDir(version), 'node_modules/.bin/ocu')
  try {
    const client = await connect(executable, false, CHECK_ENV).catch(() => {
      throw new Error('it did not start')
    })
    try {
      const { tools } = await client.listTools()
      const problem = toolProblem(tools as OcuTool[])
      if (problem) throw new Error(problem)
      const apps = (await client.callTool({ name: 'list_apps', arguments: {} })) as {
        isError?: boolean
        content?: { text?: string }[]
      }
      if (apps.isError || !parseApps(apps.content?.[0]?.text ?? '').length)
        throw new Error('it could not list this Mac’s apps')
    } finally {
      await client.close().catch(() => {})
    }
    const before = managedOcu(current)
    if (!before) return null
    const read = (file: string, args: string[]) => run(file, args, CHECK_ENV).then(({ stdout }) => stdout)
    const [had, has] = [await ocuPermissions(before, read), await ocuPermissions(executable, read)]
    if (had?.allGranted && !has?.allGranted) return 'macOS asks for Accessibility or Screen Recording again'
    const [was, is] = [await lockedUse(before, run), await lockedUse(executable, run)]
    if (was.on && (!is.on || (was.ready && !is.ready)))
      return 'working behind the lock screen needs your approval again'
    return null
  } finally {
    await stopHelpers(version, run)
  }
}

/** Ends the helper apps a checked or removed release left running. */
async function stopHelpers(version: string, run: Run): Promise<void> {
  const pattern = `^${appOf(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`
  await run('/usr/bin/pkill', ['-f', pattern]).catch(() => {})
}

interface Saved {
  releases?: OcuReleases
  seen?: SeenVersions
  /** A release that is not tried again by itself, and why. */
  failed?: { version: string; reason: string }
  /** A release that is fine but would ask macOS for something again, so the person chooses when. */
  approval?: { version: string; reason: string }
  /** The last attempt that failed before the release itself could be judged, such as no network. */
  error?: string
}

export interface OcuUpdatesHost {
  read(): Saved
  write(saved: Saved): void
  /** The person's switch beside computer use. */
  automatic(): boolean
  /** The same choices the provider CLIs follow: look for new versions at all, and let a new one wait a day. */
  checks(): boolean
  waits(): boolean
  /** Why the computer cannot be interrupted now, or null: an agent or a person using it, or a locked Mac. */
  busy(): Promise<string | null>
  /** Ends the running helper, so the next call starts the release now in place. */
  close(): Promise<void>
  /** Starts the release now in place and reads something harmless from it. */
  start(): Promise<unknown>
  warm(): void
  changed(): void
}

/** Keeps Ramu's own copy of Open Computer Use current without a Ramu release. A custom path is never touched. */
export class OcuUpdates {
  private timer: ReturnType<typeof setTimeout> | undefined
  private closed = false
  private working: Promise<void> | null = null
  private phase: ComputerAppUpdate['phase']
  /** True for the seconds in which the running release is replaced. */
  swapping = false

  constructor(
    private readonly host: OcuUpdatesHost,
    private readonly fetchReleases: () => Promise<OcuReleases> = async () =>
      parseReleases(await officialText(REGISTRY)),
    private readonly install: (version: string) => Promise<unknown> = installOcu,
    private readonly verify: (
      version: string,
      integrity: string,
      current: string,
    ) => Promise<string | null> = verifyRelease,
    private readonly idleCheckMs = IDLE_CHECK_MS,
  ) {}

  /** The first look comes soon after a start and then on the provider CLIs' schedule. */
  start(delay = FIRST_CHECK_MS): void {
    clearTimeout(this.timer)
    if (this.closed || process.platform !== 'darwin') return
    this.timer = setTimeout(() => void this.scheduled(), delay)
    this.timer.unref?.()
  }

  close(): void {
    this.closed = true
    clearTimeout(this.timer)
  }

  private async scheduled(): Promise<void> {
    if (this.current() && (this.host.checks() || this.host.automatic())) {
      await this.check().catch(() => {})
      if (this.host.automatic()) await this.update(false).catch(() => {})
    }
    this.start(CHECK_MS)
  }

  /** The release Ramu installed and runs; null for a custom path, someone else's copy, or none. */
  private current(): string | null {
    if (process.env.RAMU_OCU_PATH) return null
    const { installedVersion } = ocuUpdateStatus()
    return installedVersion && managedOcu(installedVersion) && ocuExecutable() === managedOcu(installedVersion)
      ? installedVersion
      : null
  }

  private save(change: Partial<Saved>): void {
    this.host.write({ ...this.host.read(), ...change })
    this.host.changed()
  }

  async check(): Promise<void> {
    const releases = await this.fetchReleases()
    const { version } = pickRelease(releases)
    this.save({ releases, ...(version ? { seen: recordSeen(this.host.read().seen ?? {}, version) } : {}) })
  }

  /** The release to move to: the newest that has waited, or the one this Ramu was checked with, whichever is newer. */
  private target(wait: boolean): string {
    const { releases, seen = {} } = this.host.read()
    const newest = releases ? pickRelease(releases).version : null
    const offered = newest && offeredVersion(seen, newest, { wait, pins: true })
    return offered && supportedOcu(offered) && newerVersion(offered, OCU_VERSION) ? offered : OCU_VERSION
  }

  status(): ComputerAppUpdate {
    const base = ocuUpdateStatus()
    const current = this.current()
    if (!base.managed || !current)
      return { ...base, ...(current || base.managed ? { automatic: this.host.automatic() } : {}) }
    const saved = this.host.read()
    const version = this.target(this.host.waits())
    const newest = this.target(false)
    const waitsUntil = newerVersion(newest, version) && saved.seen?.[newest]
    const available = newerVersion(version, current)
    const held = saved.releases ? pickRelease(saved.releases).held : null
    const note = (entry?: { version: string; reason: string }) =>
      entry && available && entry.version === version ? entry.reason : undefined
    const previous = activeOcu()?.previous
    return {
      ...base,
      supportedVersion: available ? version : current,
      updateAvailable: available,
      automatic: this.host.automatic(),
      ...(this.phase ? { phase: this.phase } : {}),
      ...(previous && managedOcu(previous) ? { previousVersion: previous } : {}),
      ...(waitsUntil ? { waitingVersion: newest, waitingUntil: settlesAt(waitsUntil) } : {}),
      ...(held ? { heldVersion: held } : {}),
      ...(note(saved.approval) ? { approval: note(saved.approval) } : {}),
      ...(note(saved.failed) || (available && saved.error) ? { problem: note(saved.failed) ?? saved.error } : {}),
    }
  }

  /**
   * Moves to the newest release this Ramu may use. By itself it waits until nobody uses the computer, and leaves alone a
   * release that failed or needs the person; when the person asks, it says at once why it cannot.
   */
  async update(byPerson: boolean): Promise<void> {
    if (this.working) {
      if (!byPerson) return
      if (this.phase !== 'waiting') throw new Error('Open Computer Use is already updating.')
      throw new Error((await this.host.busy()) ?? 'Open Computer Use is already updating.')
    }
    this.working = this.move(byPerson).finally(() => {
      this.working = null
      this.show(undefined)
    })
    return this.working
  }

  private show(phase: ComputerAppUpdate['phase']): void {
    if (this.phase === phase) return
    this.phase = phase
    this.host.changed()
  }

  private async move(byPerson: boolean): Promise<void> {
    const from = this.current()
    if (!from) return
    // The person's own Update takes the newest one at once, as for a provider CLI.
    const version = this.target(!byPerson && this.host.waits())
    if (!newerVersion(version, from)) return
    const saved = this.host.read()
    if (!byPerson && [saved.failed?.version, saved.approval?.version].includes(version)) return
    if (byPerson) await this.refuseWhenBusy()
    this.show('installing')
    // Says which release runs before another one is beside it, so an update cut short leaves this one in use.
    setActiveOcu({ ...activeOcu(), version: from })
    let integrity = saved.releases?.integrity[version]
    try {
      if (!integrity) {
        await this.check()
        integrity = this.host.read().releases?.integrity[version]
      }
      if (!integrity) throw new Error(`npm does not list Open Computer Use ${version}.`)
      await this.install(version)
    } catch (error) {
      // No network or no npm says nothing about the release, so the next check tries it again.
      this.save({ error: error instanceof Error ? error.message : String(error) })
      await this.discard(version)
      throw error
    }
    let approval: string | null
    try {
      if (!(await this.untilIdle(byPerson))) return await this.discard(version)
      this.show('installing')
      approval = await this.verify(version, integrity, from)
    } catch (error) {
      return this.reject(version, error)
    }
    if (approval && !byPerson) {
      this.save({ approval: { version, reason: approval }, error: undefined })
      return this.discard(version)
    }
    if (!(await this.untilIdle(byPerson))) return this.discard(version)
    if (await this.swap({ version, previous: from }, { ...activeOcu(), version: from })) {
      this.save({ failed: undefined, approval: undefined, error: undefined })
      await this.prune()
    } else await this.reject(version, new Error('it did not start in place of the earlier one'))
  }

  private async reject(version: string, error: unknown): Promise<never> {
    const reason = error instanceof Error ? error.message : String(error)
    this.save({ failed: { version, reason }, error: undefined })
    await this.discard(version)
    throw new Error(`Open Computer Use ${version} was not used: ${reason}.`)
  }

  private async refuseWhenBusy(): Promise<void> {
    const busy = await this.host.busy()
    if (busy) throw new Error(busy)
  }

  /** Waits for a moment nobody uses the computer; false when the person turned automatic updates off meanwhile. */
  private async untilIdle(byPerson: boolean): Promise<boolean> {
    for (;;) {
      if (this.closed) return false
      if (!byPerson && !this.host.automatic()) return false
      if (!(await this.host.busy())) return true
      if (byPerson) return this.refuseWhenBusy().then(() => true)
      this.show('waiting')
      await new Promise<void>((resolve) => setTimeout(resolve, this.idleCheckMs).unref?.())
    }
  }

  /** Runs `next` from now on, or puts `before` back when it does not start. */
  private async swap(next: { version: string; previous?: string }, before: typeof next): Promise<boolean> {
    this.swapping = true
    try {
      await this.host.close()
      setActiveOcu(next)
      try {
        await this.host.start()
        return true
      } catch {
        await this.host.close()
        setActiveOcu(before)
        return false
      }
    } finally {
      this.swapping = false
      this.host.warm()
    }
  }

  /** Goes back to the release before this one, and does not move to this one again by itself. */
  async rollBack(): Promise<void> {
    if (this.working || this.swapping) throw new Error('Wait for the Open Computer Use update to finish.')
    const from = this.current()
    const previous = activeOcu()?.previous
    if (!from || !previous || !managedOcu(previous)) throw new Error('There is no earlier version to go back to.')
    await this.refuseWhenBusy()
    if (!(await this.swap({ version: previous, previous: from }, { version: from, previous })))
      throw new Error(`Open Computer Use ${previous} did not start, so ${from} stays in use.`)
    this.save({ failed: { version: from, reason: 'you went back to the version before it' }, error: undefined })
  }

  private async discard(version: string): Promise<void> {
    const active = activeOcu()
    if (version !== active?.version && version !== active?.previous) await this.remove(version)
  }

  /** Keeps the release in use and the one before it. */
  private async prune(): Promise<void> {
    for (const version of managedVersions()) await this.discard(version)
  }

  private async remove(version: string): Promise<void> {
    await stopHelpers(version, execute)
    await rm(managedDir(version), { recursive: true, force: true }).catch(() => {})
  }
}
