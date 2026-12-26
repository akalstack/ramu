// Simlock, the device daemon under Ramu's test devices, and agent-device, which it supervises: installed pinned into
// Ramu's tools folder, run with Ramu's own Node, and configured for what Ramu relies on. Agents never see either.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { chmod, copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { newerVersion } from '@ramu/shared/version'
import { BadRelease } from '../background/toolUpdates'
import { defaultUserData } from '../config'
import { ocuToolsDir } from '../computer/ocu'
import { ensureToolsOnPath, findExecutable } from '../providers/providerBinaries'

/** A Simlock release and the agent-device it was built with. They speak one RPC protocol, so they only move together. */
export interface SimlockPair {
  simlock: string
  agentDevice: string
}

/** The pair a new setup starts from. Newer ones are found and checked on the host (simlockUpdate.ts). */
export const TESTED_PAIR: SimlockPair = { simlock: '0.12.0', agentDevice: '0.22.4' }
/** The oldest release this Ramu works with, so an installation keeps working until its update is checked. */
export const OLDEST_SIMLOCK = '0.9.0'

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

const releaseDir = (version: string) => join(ocuToolsDir(), `simlock-${version}`)
/** Which installed pair is in use. Beside the tools, since every Ramu on this computer shares them and the daemon. */
const choiceFile = () => join(ocuToolsDir(), 'simlock.json')

/** The pair in use and the one kept to go back to, by their Simlock versions. */
export interface SimlockChoice {
  active: string
  previous?: string
}

export function simlockChoice(): SimlockChoice | null {
  try {
    const value = JSON.parse(readFileSync(choiceFile(), 'utf8')) as Partial<SimlockChoice>
    if (typeof value.active !== 'string' || !RELEASE.test(value.active)) return null
    return {
      active: value.active,
      ...(typeof value.previous === 'string' && RELEASE.test(value.previous) ? { previous: value.previous } : {}),
    }
  } catch {
    return null
  }
}

export function chooseSimlock(choice: SimlockChoice): void {
  // Renamed into place, so another Ramu never reads half of it.
  const next = `${choiceFile()}.${process.pid}`
  writeFileSync(next, `${JSON.stringify(choice)}\n`)
  renameSync(next, choiceFile())
}

const RELEASE = /^\d+\.\d+\.\d+$/
const complete = (dir: string) =>
  existsSync(join(dir, 'node_modules/simlock/dist/cli/main.js')) &&
  existsSync(join(dir, 'node_modules/.bin/agent-device'))

/** Installed releases, newest first. */
export function simlockReleases(): string[] {
  try {
    return readdirSync(ocuToolsDir())
      .filter((name) => name.startsWith('simlock-') && RELEASE.test(name.slice('simlock-'.length)))
      .map((name) => name.slice('simlock-'.length))
      .filter((version) => complete(releaseDir(version)))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  } catch {
    return []
  }
}

/** The release in use: the chosen one, otherwise what an earlier Ramu set up and this one still works with. */
export function activeSimlock(): string | null {
  const usable = (version: string) => !newerVersion(OLDEST_SIMLOCK, version) && complete(releaseDir(version))
  const chosen = simlockChoice()?.active
  if (chosen && usable(chosen)) return chosen
  return [TESTED_PAIR.simlock, OLDEST_SIMLOCK].find(usable) ?? null
}

export const simlockToolDir = (version = activeSimlock() ?? TESTED_PAIR.simlock) => releaseDir(version)

/** The pair installed as `version`, read from its own packages. */
export function installedPair(version: string): SimlockPair | null {
  const of = (name: string) => {
    const value = JSON.parse(readFileSync(join(releaseDir(version), 'node_modules', name, 'package.json'), 'utf8')) as {
      version?: unknown
    }
    if (typeof value.version !== 'string') throw new Error(`${name} has no version.`)
    return value.version
  }
  try {
    return { simlock: of('simlock'), agentDevice: of('agent-device') }
  } catch {
    return null
  }
}
/** Kept short: the daemon's socket path must fit macOS's 103-byte limit. */
export const simlockHome = () => process.env.RAMU_SIMLOCK_HOME ?? join(homedir(), '.ramu/simlock')
/** agent-device's own state, apart from any copy the person runs themselves in ~/.agent-device. */
export const agentDeviceHome = (home = simlockHome()) => join(home, 'agent-device')
const shimDir = (dir: string) => join(dir, 'bin')
const cliMain = (dir: string) => join(dir, 'node_modules/simlock/dist/cli/main.js')
export const agentDeviceExecutable = (dir = simlockToolDir()) => join(dir, 'node_modules/.bin/agent-device')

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
function refreshSimlockShim(dir: string): void {
  const shim = join(shimDir(dir), 'node')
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
export function simlockEnvironment(dir = simlockToolDir(), home = simlockHome()): NodeJS.ProcessEnv {
  refreshSimlockShim(dir)
  const java = javaHome()
  return {
    ...process.env,
    PATH: `${shimDir(dir)}:${process.env.PATH ?? '/usr/bin:/bin'}`,
    SIMLOCK_HOME: home,
    AGENT_DEVICE_HOME: agentDeviceHome(home),
    ...(java ? { JAVA_HOME: java } : {}),
  }
}

export const simlockInstalled = () => activeSimlock() !== null

/** The newest release installed here that this Ramu does not use, which **Set up** moves on from. */
function earlierSimlock(): string | null {
  const active = activeSimlock()
  const earlier = simlockReleases().find((version) => version !== active)
  return earlier ? releaseDir(earlier) : null
}

export type Exec = (file: string, args: string[], env?: NodeJS.ProcessEnv, timeoutMs?: number) => Promise<string>
export const execute: Exec = (file, args, env, timeoutMs = 600_000) =>
  new Promise((resolve, reject) =>
    execFile(
      file,
      args,
      { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8', env },
      (error, stdout, stderr) =>
        error ? reject(new SimlockCliError(stderr.trim() || error.message, stdout)) : resolve(stdout),
    ),
  )

export const processTable = () =>
  new Promise<string>((resolve, reject) =>
    execFile('ps', ['-axo', 'pid=,command='], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    ),
  )

/** The executable the daemon of the pair in `dir` runs on, in `ps` output of process ids and command lines. */
function daemonExecutable(table: string, dir = simlockToolDir()): string | null {
  const main = ` ${join(dir, 'node_modules/simlock/dist/daemon/main.js')}`
  for (const line of table.split('\n')) {
    const command = /^\s*\d+\s+(.*)$/.exec(line)?.[1]
    const end = command?.indexOf(main) ?? -1
    if (end > 0) return command!.slice(0, end)
  }
  return null
}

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

/** Which installation and data a Simlock command runs on, when not the one in use. */
export interface SimlockAt {
  dir?: string
  home?: string
  timeoutMs?: number
}

/** Runs the installed Simlock CLI with Ramu's Node; output is its JSON or text, as the command prints it. */
export function simlock(args: string[], exec: Exec = execute, at: SimlockAt = {}): Promise<string> {
  const dir = at.dir ?? simlockToolDir()
  return exec(join(shimDir(dir), 'node'), [cliMain(dir), ...args], simlockEnvironment(dir, at.home), at.timeoutMs)
}

/** A Simlock passthrough command whose output is bytes, such as an Android screenshot. */
export function simlockBytes(args: string[]): Promise<Buffer> {
  const dir = simlockToolDir()
  return new Promise((resolve, reject) =>
    execFile(
      join(shimDir(dir), 'node'),
      [cliMain(dir), ...args],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60_000, env: simlockEnvironment(dir) },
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
 * Installs one pair of Simlock and agent-device under Ramu's tools folder with npm, and a `node` that is Ramu's own, so
 * their scripts and the daemon run on the Node Ramu ships rather than whatever is on PATH.
 */
export async function installSimlock(
  exec: Exec = execute,
  npm?: string | null,
  pair: SimlockPair = TESTED_PAIR,
): Promise<void> {
  // npm is looked for once the person's tools are on PATH, so one only their shell knows of is found too.
  await ensureToolsOnPath()
  if (npm === undefined) npm = findExecutable('npm')
  if (!npm) throw new Error('Install Node.js (npm) first, then try again.')
  const dir = releaseDir(pair.simlock)
  await mkdir(join(dir, 'bin'), { recursive: true })
  await exec(npm, [
    'install',
    '--prefix',
    dir,
    '--no-audit',
    '--no-fund',
    '--save-exact',
    `simlock@${pair.simlock}`,
    `agent-device@${pair.agentDevice}`,
  ])
  const shim = join(dir, 'bin/node')
  await writeFile(shim, shimText())
  await chmod(shim, 0o755)
  const version = await simlock(['--version'], exec, { dir }).then(
    (printed) => printed.trim(),
    (error: unknown) => {
      throw new BadRelease(`Simlock ${pair.simlock} does not start: ${String(error).split('\n')[0]!.slice(0, 200)}`)
    },
  )
  if (version !== pair.simlock) throw new BadRelease(`Installed Simlock ${version}, expected ${pair.simlock}.`)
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

/** What the check of a pair that just started may ask of its daemon. */
export interface SimlockProbe {
  run: (args: string[]) => Promise<string>
  /** As Ramu's operator, or with `token`. */
  send: (path: string, init?: RequestInit, token?: string) => Promise<Response>
  createToken: () => Promise<{ id: string; secret: string }>
  revokeToken: (id: string) => Promise<void>
}

/** How often to look for the daemon's end, a quarter second apart. */
const STOP_LOOKS = 80

/** Simlock's records and settings. Devices and starting points are folders beside them that no release rewrites. */
const DATA_FILES = ['state.db', 'state.db-wal', 'state.db-shm', 'config.json']
const keptData = (version: string) => join(simlockHome(), 'ramu-kept', version)

async function keepData(version: string) {
  await rm(keptData(version), { recursive: true, force: true })
  await mkdir(keptData(version), { recursive: true, mode: 0o700 })
  for (const name of DATA_FILES)
    if (existsSync(join(simlockHome(), name))) await copyFile(join(simlockHome(), name), join(keptData(version), name))
}

async function restoreData(version: string) {
  if (!existsSync(keptData(version))) return
  for (const name of DATA_FILES) {
    await rm(join(simlockHome(), name), { force: true })
    if (existsSync(join(keptData(version), name)))
      await copyFile(join(keptData(version), name), join(simlockHome(), name))
  }
}

/**
 * agent-device refuses to keep its state under a folder others may write to, which a Linux account with umask 002
 * makes of `~/.ramu`. Only Ramu's own folders are changed; it alone writes in them.
 */
async function keepFoldersPrivate() {
  await mkdir(simlockHome(), { recursive: true, mode: 0o700 })
  for (const folder of [simlockHome(), join(homedir(), '.ramu')]) {
    const mode = await stat(folder).then(
      (found) => found.mode & 0o777,
      () => 0,
    )
    if (mode & 0o022) await chmod(folder, mode & ~0o022)
  }
}

/** Removes an installed pair with the data kept for it. */
export async function removeSimlock(version: string): Promise<void> {
  await rm(releaseDir(version), { recursive: true, force: true })
  await rm(keptData(version), { recursive: true, force: true })
}

/**
 * The daemon on this host as Ramu uses it: installed, configured with Ramu's settings, running, and reached over
 * loopback with an operator token made at each start and held only in memory, so no Simlock secret is ever stored.
 */
export class SimlockHost {
  private operator: string | null = null
  private preparing: Promise<void> | null = null
  private renewing: Promise<void> | null = null
  /** A move to another pair under way, which everything that needs the daemon waits for. Never rejects. */
  private switching: Promise<void> | null = null

  constructor(
    /** Settings the person chose, written over Ramu's own, such as keeping a spare device ready. */
    private readonly chosen: () => Record<string, string> = () => ({}),
    private readonly exec: Exec = execute,
    private readonly http: typeof fetch = fetch,
    readonly label = tokenLabel(process.env.RAMU_USER_DATA || defaultUserData()),
    private readonly processes: () => Promise<string> = processTable,
  ) {}

  /** Applies a changed choice: the daemon restarts with it, and leases survive the restart. */
  reconfigure(): Promise<void> {
    this.preparing = null
    return this.ready()
  }

  /** Configures and starts the daemon once per server start; later calls wait for the same work. */
  ready(): Promise<void> {
    if (this.switching) return this.switching.then(() => this.ready())
    if (!simlockInstalled()) return Promise.reject(new Error('Set up test devices first.'))
    this.preparing ??= this.prepare().catch((error: unknown) => {
      this.preparing = null
      throw error
    })
    return this.preparing
  }

  /**
   * Ready to give a device out. The daemon outlives the service that started it and starts agent-device with the
   * executable it runs on itself, so one whose copy of Ramu is gone (an update's old copy was cleaned up, a checkout
   * deleted) can start none. It moves to this Ramu's, unless a thread of any Ramu here holds a device: a restart ends
   * agent-device's sessions.
   */
  async leaveMissingCopy(): Promise<void> {
    await this.ready()
    const runsOn = daemonExecutable(await this.processes().catch(() => ''))
    if (!runsOn || runsOn === process.execPath || existsSync(runsOn)) return
    if (!this.switching) {
      // A restart that fails is met by the open itself, whose own error says more.
      this.switching = this.stopWhenFree().then(
        () => void (this.switching = null),
        () => void (this.switching = null),
      )
    }
    await this.ready()
  }

  private async stopWhenFree() {
    const status = lastJson<SimlockStatus>(await simlock(['status', '--json'], this.exec))
    if (status.leases.length || status.waiting.length || status.installs?.length) return
    this.preparing = null
    await this.stopDaemon()
  }

  /**
   * Installs the tested pair, or repairs the one in use. A release too old for this Ramu moves to the tested pair on
   * the same data: only one daemon runs per user and several Ramus share it, so it is stopped only while no thread of
   * any of them holds or waits for a device, and only once the new pair is installed, so a download that fails leaves
   * test devices as they were.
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
    const active = activeSimlock()
    const pair = (active && installedPair(active)) || TESTED_PAIR
    await installSimlock(this.exec, undefined, pair)
    if (earlier) {
      try {
        // Asked again, since installing takes long enough for a thread to open one.
        await free()
      } catch (error) {
        // Left as if it were not installed, so this can be done again later.
        await rm(join(releaseDir(pair.simlock), 'node_modules'), { recursive: true, force: true })
        throw error
      }
      await before(['daemon', 'stop']).catch(() => {})
    }
    this.preparing = null
  }

  /** Every setting Ramu writes for the pair installed in `dir`: its own, the person's choices and agent-device's path. */
  settings(dir = simlockToolDir()): Record<string, string> {
    return { ...SIMLOCK_CONFIG, ...this.chosen(), 'capabilities.agent-device.command': agentDeviceExecutable(dir) }
  }

  /**
   * Moves the daemon to another installed pair on the same data, and stays there only when `verify` passes. Simlock runs
   * one daemon per user, so the new one can start only once the old one stopped: anything that asks for a device
   * meanwhile waits. Resolves with false, changing nothing, while a thread of any Ramu here uses or waits for a device.
   *
   * A release may upgrade Simlock's data, which an older one then refuses to open. The data is copied first, and put
   * back when the new pair fails. Going `back` keeps today's data when the older release can still read it.
   */
  switchTo(
    version: string,
    options: { busy: () => boolean; verify: (daemon: SimlockProbe) => Promise<void>; back?: boolean },
  ): Promise<boolean> {
    if (this.switching) return Promise.resolve(false)
    const work = this.moveTo(version, options)
    this.switching = work.then(
      () => void (this.switching = null),
      () => void (this.switching = null),
    )
    return work
  }

  private async moveTo(version: string, { busy, verify, back }: Parameters<SimlockHost['switchTo']>[1]) {
    const from = activeSimlock()
    if (!from) throw new Error('Set up test devices first.')
    await (this.preparing ??= this.prepare())
    const status = lastJson<SimlockStatus>(await simlock(['status', '--json'], this.exec))
    if (busy() || status.leases.length || status.waiting.length || status.installs?.length) return false
    const chosen = simlockChoice()
    try {
      await this.stopDaemon()
      await keepData(from)
      chooseSimlock({ active: version, previous: from })
      try {
        await this.startAs(version)
      } catch (error) {
        if (!back || !existsSync(keptData(version))) throw error
        await this.stopDaemon()
        await restoreData(version)
        await this.startAs(version)
      }
      await verify({
        run: (args) => simlock(args, this.exec),
        send: (path, init, token) => this.send(path, init, token ?? this.operator),
        createToken: () => this.createToken('agent', 'check'),
        revokeToken: (id) => this.revokeToken(id),
      })
    } catch (error) {
      if (simlockChoice()?.active === version) {
        await this.stopDaemon().catch(() => {})
        await restoreData(from)
      }
      chooseSimlock(chosen ?? { active: from })
      // The working pair runs again before anything that waited goes on; a failure here is met by the next use.
      await this.startAs(from).catch(() => (this.preparing = null))
      throw error
    }
    return true
  }

  /** Starts the chosen pair, naming its agent-device before the daemon first runs so it never starts the other one's. */
  private async startAs(version: string) {
    const command = agentDeviceExecutable(simlockToolDir(version))
    await simlock(['config', 'set', 'capabilities.agent-device.command', command], this.exec)
    this.preparing = this.prepare()
    await this.preparing
  }

  /** Stops the daemon and waits until it closed its database, which it does after it answered. */
  private async stopDaemon() {
    await simlock(['daemon', 'stop'], this.exec)
    for (let look = 0; look < STOP_LOOKS; look++) {
      const text = await simlock(['daemon', 'status'], this.exec).catch(() => '')
      if (/stopped/i.test(text) && (look >= STOP_LOOKS / 2 || !existsSync(join(simlockHome(), 'state.db-wal')))) return
      await new Promise((done) => setTimeout(done, 250))
    }
    throw new Error('Simlock did not stop.')
  }

  private async prepare() {
    await keepFoldersPrivate()
    const wanted = this.settings()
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
    await this.switching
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

  private send(path: string, init: RequestInit = {}, token: string | null): Promise<Response> {
    return this.http(`${simlockUrl()}${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${token}` },
    })
  }

  /**
   * A loopback request as the operator, or as `holder` (a thread's own token) for what only a lease's holder may do,
   * such as turning its device. Tokens never leave this process.
   */
  async request(path: string, init: RequestInit = {}, holder?: string): Promise<Response> {
    await this.ready()
    const send = (token: string | null) => this.send(path, init, token)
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
  /** System images being installed now. */
  installs?: unknown[]
  /** Absent from releases that do not say. */
  capabilities?: { name: string; state: string; reason?: string }[]
  daemon?: { version?: string }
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
