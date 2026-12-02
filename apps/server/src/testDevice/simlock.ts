// Simlock, the device daemon under Ramu's test devices, and agent-device, which it supervises: installed pinned into
// Ramu's tools folder, run with Ramu's own Node, and configured for what Ramu relies on. Agents never see either.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { defaultUserData } from '../config'
import { ocuToolsDir } from '../computer/ocu'
import { ensureToolsOnPath, findExecutable } from '../providers/providerBinaries'

/** The releases Ramu installs and was checked against; the pin moves only after the plan's checks pass again. */
export const SIMLOCK_VERSION = '0.9.0'
/** Simlock 0.9.0 speaks agent-device's RPC protocol 3, which 0.21.40 began; they move together. */
export const AGENT_DEVICE_VERSION = '0.21.41'

/** Simlock's own cap on devices running at once, put back when the person leaves it to the host's memory. */
export const SIMLOCK_DEFAULT_MAX_RUNNING = 7

/** Simlock's settings for the person's choices on the Test devices page. */
export function chosenConfig(choice: { keepWarm: boolean; maxRunning: number | null; slim: boolean }) {
  return {
    'warmPool.enabled': String(choice.keepWarm),
    'capacity.config.limits.maxRunning': String(choice.maxRunning ?? SIMLOCK_DEFAULT_MAX_RUNNING),
    'ios.defaultMode': choice.slim ? 'slim' : 'full',
  }
}

/** Settings Ramu writes into Simlock's configuration, measured to give a sharp, smooth picture. */
export const SIMLOCK_CONFIG: Record<string, string> = {
  'http.host': '127.0.0.1',
  'http.port': '4795',
  'capabilities.stream.enabled': 'true',
  'capabilities.stream.maxDimension': '1600',
  'capabilities.stream.fps': '60',
  'capabilities.stream.bitrateKbps': '4000',
  'capabilities.input.enabled': 'true',
  'capabilities.agent-device.enabled': 'true',
}

export const simlockToolDir = () => join(ocuToolsDir(), `simlock-${SIMLOCK_VERSION}`)
/** Kept short: the daemon's socket path must fit macOS's 103-byte limit. */
export const simlockHome = () => process.env.RAMU_SIMLOCK_HOME ?? join(homedir(), '.ramu/simlock')
/** agent-device's own state, apart from any copy the person runs themselves in ~/.agent-device. */
export const agentDeviceHome = () => join(simlockHome(), 'agent-device')
const shimDir = () => join(simlockToolDir(), 'bin')
const cliMain = () => join(simlockToolDir(), 'node_modules/simlock/dist/cli/main.js')
export const agentDeviceExecutable = () => join(simlockToolDir(), 'node_modules/.bin/agent-device')

/** Android's SDK tools need Java; Android Studio carries one when the person has none installed. */
function javaHome(): string | undefined {
  if (process.env.JAVA_HOME) return process.env.JAVA_HOME
  for (const candidate of [
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    join(homedir(), 'Applications/Android Studio.app/Contents/jbr/Contents/Home'),
    '/opt/android-studio/jbr',
    join(homedir(), 'android-studio/jbr'),
  ])
    if (existsSync(candidate)) return candidate
  return undefined
}

/** The `node` Simlock runs on: Ramu's executable, which inside the desktop app is Electron run as plain Node. */
const shimText = () => `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${process.execPath}" "$@"\n`

/**
 * Points the `node` shim at the Ramu running now. The executable it was installed with moves: a development checkout
 * is deleted, an update replaces the service's copy of the app, and a shim left on the old path breaks test devices.
 */
export function refreshSimlockShim(): void {
  const shim = join(shimDir(), 'node')
  if (!existsSync(shim)) return
  try {
    if (readFileSync(shim, 'utf8') === shimText()) return
    writeFileSync(shim, shimText())
    chmodSync(shim, 0o755)
  } catch {
    // A shim that cannot be rewritten fails on use with its own error, as before.
  }
}

/** The environment Simlock and agent-device run in: Ramu's Node first on PATH, and their homes under Ramu's folder. */
export function simlockEnvironment(): NodeJS.ProcessEnv {
  refreshSimlockShim()
  const java = javaHome()
  return {
    ...process.env,
    PATH: `${shimDir()}:${process.env.PATH ?? '/usr/bin:/bin'}`,
    SIMLOCK_HOME: simlockHome(),
    AGENT_DEVICE_HOME: agentDeviceHome(),
    ...(java ? { JAVA_HOME: java } : {}),
  }
}

export const simlockInstalled = () => existsSync(cliMain()) && existsSync(agentDeviceExecutable())

/** The newest earlier release installed here, which **Set up** moves on from. */
export function earlierSimlock(): string | null {
  try {
    return (
      readdirSync(ocuToolsDir())
        .filter((name) => /^simlock-\d+\.\d+\.\d+$/.test(name) && name !== `simlock-${SIMLOCK_VERSION}`)
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        .map((name) => join(ocuToolsDir(), name))
        .find((dir) => existsSync(join(dir, 'node_modules/simlock/dist/cli/main.js'))) ?? null
    )
  } catch {
    return null
  }
}

export type Exec = (file: string, args: string[], env?: NodeJS.ProcessEnv) => Promise<string>
const execute: Exec = (file, args, env) =>
  new Promise((resolve, reject) =>
    execFile(
      file,
      args,
      { timeout: 600_000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8', env },
      (error, stdout, stderr) =>
        error ? reject(new SimlockCliError(stderr.trim() || error.message, stdout)) : resolve(stdout),
    ),
  )

/** A Simlock command that failed, with its JSON error when it printed one. */
export class SimlockCliError extends Error {
  readonly code: string | null
  constructor(
    text: string,
    /** What the command printed before it failed; `doctor` reports its findings this way. */
    readonly stdout = '',
  ) {
    const parsed = parseError(stdout) ?? parseError(text)
    super(parsed?.message ?? text)
    this.code = parsed?.code ?? null
  }
}

function parseError(text: string): { code: string; message: string } | null {
  for (const line of text.split('\n').reverse()) {
    try {
      const value = JSON.parse(line) as { error?: { code?: string; message?: string } }
      if (value.error?.message) return { code: value.error.code ?? 'UNKNOWN', message: value.error.message }
    } catch {
      // Not every line is JSON.
    }
  }
  return null
}

/** Runs the pinned Simlock CLI with Ramu's Node; output is its JSON or text, as the command prints it. */
export function simlock(args: string[], exec: Exec = execute): Promise<string> {
  return exec(join(shimDir(), 'node'), [cliMain(), ...args], simlockEnvironment())
}

/** A Simlock passthrough command whose output is bytes, such as an Android screenshot. */
export function simlockBytes(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    execFile(
      join(shimDir(), 'node'),
      [cliMain(), ...args],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60_000, env: simlockEnvironment() },
      (error, stdout, stderr) =>
        error ? reject(new SimlockCliError(stderr.toString().trim() || error.message)) : resolve(stdout),
    ),
  )
}

/** The last JSON line a Simlock command printed. */
export function lastJson<T>(stdout: string): T {
  const line = stdout
    .trim()
    .split('\n')
    .reverse()
    .find((entry) => entry.trim().startsWith('{') || entry.trim().startsWith('['))
  if (!line) throw new Error('Simlock gave no answer.')
  return JSON.parse(line) as T
}

/**
 * Installs the pinned Simlock and agent-device under Ramu's tools folder with npm, and a `node` that is Ramu's own, so
 * their scripts and the daemon run on the Node Ramu ships rather than whatever is on PATH.
 */
export async function installSimlock(exec: Exec = execute, npm?: string | null): Promise<void> {
  // npm is looked for once the person's tools are on PATH, so one only their shell knows of is found too.
  await ensureToolsOnPath()
  if (npm === undefined) npm = findExecutable('npm')
  if (!npm) throw new Error('Install Node.js (npm) first, then try again.')
  const dir = simlockToolDir()
  await mkdir(join(dir, 'bin'), { recursive: true })
  await exec(npm, [
    'install',
    '--prefix',
    dir,
    '--no-audit',
    '--no-fund',
    `simlock@${SIMLOCK_VERSION}`,
    `agent-device@${AGENT_DEVICE_VERSION}`,
  ])
  const shim = join(dir, 'bin/node')
  await writeFile(shim, shimText())
  await chmod(shim, 0o755)
  const version = (await simlock(['--version'], exec)).trim()
  if (!version.includes(SIMLOCK_VERSION)) throw new Error(`Installed Simlock ${version}, expected ${SIMLOCK_VERSION}.`)
}

/** One `simlock doctor` finding, as the setup checklist shows it. */
export interface DoctorFinding {
  platform: 'ios' | 'android' | null
  item: string
  message: string
  remedy: string | null
}

export function parseDoctor(stdout: string): DoctorFinding[] {
  const report = lastJson<{
    findings?: { platform?: string; prerequisite?: string; kind?: string; message?: string; remedy?: string }[]
  }>(stdout)
  return (report.findings ?? []).map((finding) => ({
    platform: finding.platform === 'ios' || finding.platform === 'android' ? finding.platform : null,
    item: finding.prerequisite ?? finding.kind ?? 'setup',
    message: finding.message ?? '',
    remedy: finding.remedy ?? null,
  }))
}

/** The daemon's loopback address, from the port Ramu configured. */
export const simlockUrl = () => `http://127.0.0.1:${SIMLOCK_CONFIG['http.port']}`

/**
 * Names the tokens this Ramu makes, by which its next start finds and revokes them. Several Ramus on one computer (a
 * second profile, a development build) share one Simlock, so the name is this profile's own: without it, each one's
 * start ended the devices the others' threads held.
 */
export const tokenLabel = (dataDir: string) =>
  `ramu:${createHash('sha256').update(resolve(dataDir)).digest('hex').slice(0, 12)}`

/**
 * A value as `simlock config get` prints it, which is JSON: text comes in quotes. Compared as printed, text never
 * matched, so every start of Ramu wrote it again and restarted the daemon.
 */
export function configValue(printed: string): string {
  const text = printed.trim()
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' ? text : String(value)
  } catch {
    return text
  }
}

interface TokenRecord {
  id: string
  role: string
  label?: string
}

/**
 * The daemon on this host as Ramu uses it: installed, configured with Ramu's settings, running, and reached over
 * loopback with an operator token made at each start and held only in memory, so no Simlock secret is ever stored.
 */
export class SimlockHost {
  private operator: string | null = null
  private preparing: Promise<void> | null = null
  private renewing: Promise<void> | null = null

  constructor(
    /** Settings the person chose, written over Ramu's own, such as keeping a spare device ready. */
    private readonly chosen: () => Record<string, string> = () => ({}),
    private readonly exec: Exec = execute,
    private readonly http: typeof fetch = fetch,
    readonly label = tokenLabel(process.env.RAMU_USER_DATA || defaultUserData()),
  ) {}

  /** Applies a changed choice: the daemon restarts with it, and leases survive the restart. */
  reconfigure(): Promise<void> {
    this.preparing = null
    return this.ready()
  }

  /** Configures and starts the daemon once per server start; later calls wait for the same work. */
  ready(): Promise<void> {
    if (!simlockInstalled()) return Promise.reject(new Error('Set up test devices first.'))
    this.preparing ??= this.prepare().catch((error: unknown) => {
      this.preparing = null
      throw error
    })
    return this.preparing
  }

  /**
   * Installs the pinned release. One installed earlier moves to it on the same data: only one daemon runs per user and
   * several Ramus share it, so it is stopped only while no thread of any of them holds or waits for a device, and
   * only once this release is installed, so a download that fails leaves test devices as they were.
   */
  async install(): Promise<void> {
    const earlier = simlockInstalled() ? null : earlierSimlock()
    const before = (args: string[]) =>
      this.exec(join(earlier!, 'bin', 'node'), [join(earlier!, 'node_modules/simlock/dist/cli/main.js'), ...args], {
        ...simlockEnvironment(),
        PATH: `${join(earlier!, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      })
    const free = async () => {
      // One that cannot say is not running, so nothing can be using it.
      const status = await before(['status', '--json']).then(lastJson<SimlockStatus>, () => null)
      if (status && (status.leases.length || status.waiting.length))
        throw new Error('A thread is using a test device. Set up again once every device is given back.')
    }
    if (earlier) await free()
    await installSimlock(this.exec)
    if (earlier) {
      try {
        // Asked again, since installing takes long enough for a thread to open one.
        await free()
      } catch (error) {
        // Left as if it were not installed, so this can be done again later.
        await rm(join(simlockToolDir(), 'node_modules'), { recursive: true, force: true })
        throw error
      }
      await before(['daemon', 'stop']).catch(() => {})
    }
    this.preparing = null
  }

  private async prepare() {
    const wanted = {
      ...SIMLOCK_CONFIG,
      ...this.chosen(),
      'capabilities.agent-device.command': agentDeviceExecutable(),
    }
    let changed = false
    for (const [key, value] of Object.entries(wanted)) {
      const current = configValue(await simlock(['config', 'get', key], this.exec).catch(() => ''))
      if (current === value) continue
      await simlock(['config', 'set', key, value], this.exec)
      changed = true
    }
    const running = await simlock(['daemon', 'status'], this.exec).then(
      (text) => /running/i.test(text),
      () => false,
    )
    if (running && changed) await simlock(['daemon', 'stop'], this.exec)
    if (!running || changed) await simlock(['daemon', 'start'], this.exec)
    // Applying a changed choice keeps the devices threads hold; only a start has an earlier run's to give back.
    if (this.operator) return
    // Tokens from an earlier start are useless now that their secrets are gone, so they are revoked.
    const { tokens } = lastJson<{ tokens: TokenRecord[] }>(await simlock(['token', 'list'], this.exec))
    const stale = tokens
      .filter((entry) => entry.label === this.label || entry.label?.startsWith(`${this.label} `))
      .map((entry) => entry.id)
    for (const id of stale) await simlock(['token', 'revoke', id], this.exec).catch(() => {})
    this.operator = (await this.createToken('operator')).secret
    // A device an earlier run held stays leased after Ramu stops, until its lease runs out. Its thread is gone with that
    // run, so the device goes back now instead of staying booted.
    const response = await this.http(`${simlockUrl()}/v1/leases`, {
      headers: { authorization: `Bearer ${this.operator}` },
    })
    const leases = response.ok ? ((await response.json()) as { leases: SimlockLease[] }).leases : []
    for (const lease of leases.filter((entry) => entry.ownerId && stale.includes(entry.ownerId)))
      await simlock(['release', lease.id], this.exec).catch(() => {})
  }

  /** A token for one thread's agent-device session, so each thread is its own requester with its own lease. */
  async createToken(role: 'agent' | 'operator', name?: string): Promise<{ id: string; secret: string }> {
    const label = name ? `${this.label} ${name}` : this.label
    const created = lastJson<{ secret: string; token: { id: string } }>(
      await simlock(['token', 'create', '--role', role, '--label', label], this.exec),
    )
    return { id: created.token.id, secret: created.secret }
  }

  revokeToken(id: string): Promise<void> {
    return simlock(['token', 'revoke', id], this.exec).then(
      () => {},
      () => {},
    )
  }

  /** Simlock's findings for what this host still needs, per platform, with each fix. */
  async doctor(): Promise<DoctorFinding[]> {
    const stdout = await simlock(['doctor'], this.exec).catch((error: unknown) =>
      error instanceof SimlockCliError && error.stdout ? error.stdout : Promise.reject(error),
    )
    return parseDoctor(stdout)
  }

  /** Saves the device a lease holds as a starting point under `name`. The lease ends, even when the save fails. */
  async saveBaseline(leaseId: string, name: string, note: string): Promise<void> {
    await this.ready()
    await simlock(['baseline', 'save', name, '--lease', leaseId, `--note=${note.slice(0, 200)}`], this.exec)
  }

  async baselines(): Promise<SimlockBaseline[]> {
    await this.ready()
    return lastJson<{ baselines: SimlockBaseline[] }>(await simlock(['baseline', 'list', '--json'], this.exec))
      .baselines
  }

  async removeBaseline(name: string): Promise<void> {
    await this.ready()
    await simlock(['baseline', 'remove', name, '--yes'], this.exec)
  }

  /** Leases, waiting requests and capacity, as the daemon reports them. */
  async status(): Promise<SimlockStatus> {
    await this.ready()
    return lastJson<SimlockStatus>(await simlock(['status', '--json'], this.exec))
  }

  /** Models and runtimes that can be leased, with which pair together. */
  async catalog(): Promise<SimlockCatalog> {
    await this.ready()
    return lastJson<SimlockCatalog>(await simlock(['catalog', '--json'], this.exec))
  }

  /**
   * A loopback request as the operator, or as `holder` (a thread's own token) for what only a lease's holder may do,
   * such as turning its device. Tokens never leave this process.
   */
  async request(path: string, init: RequestInit = {}, holder?: string): Promise<Response> {
    await this.ready()
    const send = (token: string | null) =>
      this.http(`${simlockUrl()}${path}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${token}` },
      })
    if (holder) return send(holder)
    const used = this.operator
    const response = await send(used)
    if (response.status !== 401) return response
    // Something else on this computer revoked the operator token, such as an earlier version of Ramu starting beside
    // this one. A new one is made, once for everything waiting on it, rather than failing until Ramu restarts.
    if (this.operator === used) {
      this.renewing ??= this.createToken('operator')
        .then((token) => void (this.operator = token.secret))
        .finally(() => (this.renewing = null))
      await this.renewing
    }
    return send(this.operator)
  }
}

/** A saved device a lease can be copied from; `staleReason` says why no copy can be made of it now. */
export interface SimlockBaseline {
  name: string
  version: number
  platform: 'ios' | 'android'
  model: string
  osVersion: string
  savedAt: string
  note?: string
  sizeBytes?: number
  staleReason?: string
}

export interface SimlockLease {
  id: string
  deviceId: string
  requesterId: string
  ownerId?: string
  grantedAt: number
  ttlMs: number
  ttlDeadline?: number
}

export interface SimlockDevice {
  id: string
  driverDeviceId: string
  address?: string
  state: string
  spec: { platform: 'ios' | 'android'; model: string; osVersion: string; physical: boolean }
}

export interface SimlockStatus {
  devices: SimlockDevice[]
  leases: SimlockLease[]
  /** Requests not yet holding a device, as Simlock reports them: `queuePosition` once `stage` is `queued`. */
  waiting: {
    requesterId?: string
    spec?: { platform?: string }
    createdAt?: number
    stage?: string
    queuePosition?: number
    reason?: string
  }[]
  capacity: Record<'ios' | 'android', { running: number; maxRunning: number; limit: number }>
}

export interface SimlockCatalog {
  platforms?: {
    platform: 'ios' | 'android'
    models: string[]
    runtimes: string[]
    defaultRuntime?: string
    /** The installed runtimes each model pairs with; an empty list means it cannot be leased here now. */
    modelRuntimes?: Record<string, string[]>
    modelClasses?: Record<string, string>
    classDefaults?: Record<string, string>
  }[]
}
