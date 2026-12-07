// Finds other Ramu services on this computer: the one holding a port this service wants, and services left running on
// this profile by an older version or a development checkout, so they can be named and stopped.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { newerVersion } from '@ramu/shared/version'
import type { PortHolder } from '@ramu/shared/types'
import { runtimeVersion } from './build'

const run = promisify(execFile)

/**
 * The repository a daemon runs from when it is a development build: its folder sits inside a Ramu checkout (the
 * workspace file beside the server package). An installed app, a background-runtime copy and an npm install are not.
 */
export function developmentCheckout(path: string, exists: (path: string) => boolean = existsSync): string | null {
  for (let dir = dirname(resolve(path)), previous = ''; dir !== previous; previous = dir, dir = dirname(dir))
    if (exists(join(dir, 'pnpm-workspace.yaml')) && exists(join(dir, 'apps', 'server', 'package.json'))) return dir
  return null
}

/**
 * One variable from a process's environment as `ps -Eww` prints it after the command (space separated, values may hold
 * spaces) or as `/proc/<pid>/environ` holds it (NUL separated). A value ends where the next `NAME=` begins.
 */
export function environmentValue(text: string, name: string): string | null {
  const match = new RegExp(`(?:^|[\\s\\0])${name}=(.*?)(?=\\0|\\s[A-Za-z_][A-Za-z0-9_]*=|$)`).exec(text)
  return match ? match[1]! : null
}

/** A Ramu desktop service: Electron running the bundled `out/main/daemon.js`. */
const DAEMON_ENTRY = /\/out\/main\/daemon\.js(?=[\s\0]|$)/

export interface RamuDaemon {
  pid: number
  ppid: number
  daemonPath: string
  /** The profile it serves, from RAMU_USER_DATA; null when its environment could not be read. */
  userData: string | null
  version: string
  /** The checkout it runs from, for a development build. */
  checkout: string | null
  /** Started for an end-to-end run or a screenshot (RAMU_E2E_HEADLESS). */
  e2e: boolean
  /** Started at login by the service manager (RAMU_SUPERVISOR), which keeps a standby copy waiting to take over. */
  supervised: boolean
}

/**
 * The Ramu service a process is, from its command line and environment, or null for anything else. The command comes
 * first: on Linux its arguments are NUL separated, as `/proc/<pid>/cmdline` keeps them, and `\0` separates it from the
 * environment; macOS `ps -Eww` separates both with spaces, and an argument path begins with a slash.
 */
export function ramuDaemonOf(
  pid: number,
  ppid: number,
  text: string,
  versionOf: (daemonPath: string) => string = runtimeVersion,
): RamuDaemon | null {
  const entry = DAEMON_ENTRY.exec(text)
  if (!entry) return null
  const end = entry.index + entry[0].length
  const start = Math.max(text.lastIndexOf(' /', entry.index) + 1, text.lastIndexOf('\0', entry.index) + 1)
  const daemonPath = text.slice(start, end)
  return {
    pid,
    ppid,
    daemonPath,
    userData: environmentValue(text, 'RAMU_USER_DATA'),
    version: environmentValue(text, 'RAMU_APP_VERSION') || versionOf(daemonPath),
    checkout: developmentCheckout(daemonPath),
    e2e: environmentValue(text, 'RAMU_E2E_HEADLESS') === '1',
    supervised: environmentValue(text, 'RAMU_SUPERVISOR') === '1',
  }
}

const samePath = (a: string, b: string) => resolve(a) === resolve(b)

/**
 * Why a Ramu service on this profile, other than this one, should be stopped by the installed runtime, or null to leave
 * it. One left from an older version, a development build whose app is gone (its parent is init or launchd), and an
 * end-to-end run's service never belong next to the installed one. An older installed copy the login service started
 * is left: it waits on the profile's socket and takes over only once this service has gone.
 */
export function staleReason(
  daemon: Pick<RamuDaemon, 'version' | 'checkout' | 'e2e' | 'ppid' | 'supervised'>,
  current: { version: string },
): 'older' | 'development' | 'test' | null {
  if (daemon.e2e) return 'test'
  if (daemon.checkout) return daemon.ppid === 1 ? 'development' : null
  return !daemon.supervised && newerVersion(current.version, daemon.version) ? 'older' : null
}

/** Every Ramu desktop service running on this computer, with its profile. macOS and Linux; elsewhere none. */
export async function listRamuDaemons(platform = process.platform): Promise<RamuDaemon[]> {
  if (platform === 'linux') {
    const found: RamuDaemon[] = []
    for (const name of readdirSync('/proc').filter((entry) => /^\d+$/.test(entry))) {
      const pid = Number(name)
      const [command, environment, stat] = await Promise.all([
        readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''),
        readFile(`/proc/${pid}/environ`, 'utf8').catch(() => ''),
        readFile(`/proc/${pid}/stat`, 'utf8').catch(() => ''),
      ])
      if (!DAEMON_ENTRY.test(command.replaceAll('\0', ' '))) continue
      const ppid = Number(/\)\s+\S+\s+(\d+)/.exec(stat)?.[1] ?? 0)
      const daemon = ramuDaemonOf(pid, ppid, `${command}\0${environment}`)
      if (daemon) found.push(daemon)
    }
    return found
  }
  if (platform !== 'darwin') return []
  const { stdout } = await run('/bin/ps', ['-axEww', '-o', 'pid=,ppid=,command='], {
    timeout: 5000,
    maxBuffer: 64_000_000,
  }).catch(() => ({ stdout: '' }))
  const found: RamuDaemon[] = []
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    const daemon = match && ramuDaemonOf(Number(match[1]), Number(match[2]), match[3]!)
    if (daemon) found.push(daemon)
  }
  return found
}

/** One process's command line and environment, read the same way as `listRamuDaemons`. */
async function readProcess(pid: number, platform = process.platform): Promise<{ ppid: number; text: string } | null> {
  if (platform === 'linux') {
    const [command, environment, stat] = await Promise.all([
      readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''),
      readFile(`/proc/${pid}/environ`, 'utf8').catch(() => ''),
      readFile(`/proc/${pid}/stat`, 'utf8').catch(() => ''),
    ])
    if (!command) return null
    return { ppid: Number(/\)\s+\S+\s+(\d+)/.exec(stat)?.[1] ?? 0), text: `${command}\0${environment}` }
  }
  if (platform !== 'darwin') return null
  const { stdout } = await run('/bin/ps', ['-Eww', '-o', 'ppid=,command=', '-p', String(pid)], {
    timeout: 3000,
    maxBuffer: 8_000_000,
  }).catch(() => ({ stdout: '' }))
  const match = /^\s*(\d+)\s+(.*)$/.exec(stdout.trim())
  return match ? { ppid: Number(match[1]), text: match[2]! } : null
}

/** The process listening on a TCP port on this computer, or null when none is found (or Windows). */
export async function listenerPid(port: number, platform = process.platform): Promise<number | null> {
  if (platform === 'win32') return null
  const first = (text: string, pattern: RegExp) => {
    const pid = Number(pattern.exec(text)?.[1] ?? 0)
    return pid > 0 ? pid : null
  }
  try {
    const { stdout } = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'], { timeout: 3000 })
    return first(stdout, /^p(\d+)$/m)
  } catch (error) {
    const output = (error as { stdout?: string }).stdout
    if (output) return first(output, /^p(\d+)$/m)
    if (platform !== 'linux') return null
    const { stdout } = await run('ss', ['-Hltnp', `sport = :${port}`], { timeout: 3000 }).catch(() => ({
      stdout: '',
    }))
    return first(stdout, /pid=(\d+)/)
  }
}

/** The program a command line runs, as a person knows it: the app bundle's name, else the executable's. */
export function programName(command: string): string {
  const app = /\/([^/]+)\.app\/Contents\/MacOS\//.exec(command)
  if (app) return app[1]!
  return basename(command.split(/[\s\0]/)[0]!)
}

/**
 * Who holds the port this service could not listen on, for Settings to name. A Ramu service is described by its
 * version, path and kind, and may be stopped from here when it serves this profile or is stale.
 */
export function describePortHolder(
  pid: number,
  process: { ppid: number; text: string } | null,
  current: { version: string; userData: string },
  versionOf?: (daemonPath: string) => string,
): PortHolder {
  if (!process) return { pid, name: '', ramu: null, stoppable: false }
  const daemon = ramuDaemonOf(pid, process.ppid, process.text, versionOf)
  if (!daemon) return { pid, name: programName(process.text), ramu: null, stoppable: false }
  const sameProfile = daemon.userData !== null && samePath(daemon.userData, current.userData)
  return {
    pid,
    name: 'Ramu',
    ramu: {
      version: daemon.version,
      path: daemon.checkout ?? daemon.daemonPath,
      development: Boolean(daemon.checkout),
      olderVersion: newerVersion(current.version, daemon.version),
      sameProfile,
    },
    stoppable: sameProfile || staleReason(daemon, current) !== null,
  }
}

/** Looks up and describes whatever listens on `port`, or null when nothing is found. */
export async function portHolder(port: number, current: { version: string; userData: string }) {
  const pid = await listenerPid(port)
  if (!pid || pid === process.pid) return null
  return describePortHolder(pid, await readProcess(pid), current)
}

/** SIGTERM, then SIGKILL if it is still there after `waitMs`. Resolves once it is gone or was never there. */
export async function stopProcess(pid: number, waitMs = 3000): Promise<void> {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    return
  }
  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    if (!processAlive(pid)) return
  }
  try {
    process.kill(pid, 'SIGKILL')
  } catch {}
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Stops the Ramu services on this profile that `staleReason` says do not belong, and says which it stopped. Run by
 * the installed runtime after it owns the profile, so it does not share a database, or a port, with one of them.
 */
export async function stopStaleDaemons(
  current: { version: string; userData: string; pid: number },
  sources: { list: () => Promise<RamuDaemon[]>; stop: (pid: number) => Promise<void> } = {
    list: () => listRamuDaemons(),
    stop: (pid) => stopProcess(pid, 10_000),
  },
): Promise<{ daemon: RamuDaemon; reason: NonNullable<ReturnType<typeof staleReason>> }[]> {
  const stopped: { daemon: RamuDaemon; reason: NonNullable<ReturnType<typeof staleReason>> }[] = []
  for (const daemon of await sources.list()) {
    if (daemon.pid === current.pid || !daemon.userData || !samePath(daemon.userData, current.userData)) continue
    const reason = staleReason(daemon, current)
    if (!reason) continue
    await sources.stop(daemon.pid)
    stopped.push({ daemon, reason })
  }
  return stopped
}

/** What a profile's owner lock says about the service holding it, so a second one can name it. */
export interface OwnerRecord {
  pid: number
  startedAt: number
  version: string
  daemonPath: string
  socketPath: string
  development: boolean
}

export function readOwnerRecord(ownerPath: string): OwnerRecord | null {
  try {
    const value = JSON.parse(readFileSync(join(ownerPath, 'owner.json'), 'utf8')) as Partial<OwnerRecord>
    if (!Number.isInteger(value.pid) || typeof value.daemonPath !== 'string') return null
    return {
      pid: value.pid!,
      startedAt: Number(value.startedAt) || 0,
      version: String(value.version ?? 'unknown'),
      daemonPath: value.daemonPath,
      socketPath: String(value.socketPath ?? ''),
      development: value.development === true,
    }
  } catch {
    return null
  }
}

/**
 * What is known about the service holding a profile's lock: its own record, or for a holder too old to write one, what
 * the process table says about it.
 */
export async function ownerOf(ownerPath: string, pid: number): Promise<OwnerRecord | null> {
  const record = readOwnerRecord(ownerPath)
  if (record?.pid === pid) return record
  const seen = await readProcess(pid)
  const daemon = seen && ramuDaemonOf(pid, seen.ppid, seen.text)
  return daemon
    ? {
        pid,
        startedAt: 0,
        version: daemon.version,
        daemonPath: daemon.daemonPath,
        socketPath: environmentValue(seen.text, 'RAMU_SOCKET') ?? '',
        development: Boolean(daemon.checkout),
      }
    : null
}

/** The holder of a profile, in a sentence for the log and for the app's start error. */
export function describeOwner(record: OwnerRecord | null, pid: number): string {
  if (!record || record.pid !== pid) return `pid ${pid}`
  const kind = record.development ? 'a development copy' : `version ${record.version}`
  return `pid ${pid}, ${kind}${record.development ? ` (${record.version})` : ''}, from ${record.daemonPath}`
}
