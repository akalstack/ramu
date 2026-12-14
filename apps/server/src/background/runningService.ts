// Finds this profile's running service whichever release started it and wherever it listens, and stops it so a restart
// can bring up the bundled one. The app and the `ramu` command share it.
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir, uptime } from 'node:os'
import { join } from 'node:path'
import { foreignSocket, forgetHostSocket, runtimeInvoke, runtimeSocket } from '@ramu/client-runtime'
import { readOwnerRecord, processAlive, type OwnerRecord } from '../ramuDaemons'
import { ownerIsLive } from '../runtimeOwner'

/** What answered, or did not, on one socket. */
export type Probe =
  | { kind: 'answers'; pid: number | null; version: string | null }
  /** Something listens but turns this client away, as a service from an older release does. */
  | { kind: 'refuses' }
  /** Nothing listens there. */
  | { kind: 'absent' }
  /** It did not answer in time, as while a service drains its agents before exiting. */
  | { kind: 'silent' }

export interface RunningService {
  socketPath: string | null
  pid: number | null
  version: string | null
  /** Whether it takes requests from this client; one that does not is stopped by its process ID instead. */
  answers: boolean
}

/** The holder of the profile's owner lock, which every release since the lock arrived keeps in the same place. */
export function liveOwner(
  userData: string,
  system: { alive: (pid: number) => boolean; bootedAtMs: number } = {
    alive: processAlive,
    bootedAtMs: Date.now() - uptime() * 1000,
  },
): OwnerRecord | null {
  const ownerPath = join(userData, 'runtime-owner')
  try {
    const pidPath = join(ownerPath, 'pid')
    const pid = Number(readFileSync(pidPath, 'utf8'))
    if (!Number.isInteger(pid) || pid < 1 || !ownerIsLive(pid, statSync(pidPath).mtimeMs, system)) return null
    const record = readOwnerRecord(ownerPath)
    return record?.pid === pid
      ? record
      : { pid, startedAt: 0, version: 'unknown', daemonPath: '', socketPath: '', development: false }
  } catch {
    return null
  }
}

/** The per-user temp folder macOS gives apps started from the Dock or launchd, whatever this shell's TMPDIR says. */
function darwinUserTemp(): string | null {
  try {
    return (
      execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8', timeout: 2000 }).trim() || null
    )
  } catch {
    return null
  }
}

/**
 * The temp folders a service's socket may be in. Its path follows TMPDIR, which differs between the app, launchd, a
 * shell and the tools that set their own, so a command looking only in its own finds no service.
 */
export function socketFolders(
  platform: NodeJS.Platform = process.platform,
  own: string = tmpdir(),
  userTemp: () => string | null = darwinUserTemp,
): string[] {
  if (platform === 'win32') return []
  const folders = [own, ...(platform === 'darwin' ? [userTemp()] : []), '/tmp']
  return [...new Set(folders.filter((dir): dir is string => !!dir).map((dir) => dir.replace(/(.)\/+$/, '$1')))]
}

/** Every socket this profile's service may listen on, most likely first. */
export function serviceSockets(
  userData: string,
  preferred: string,
  owner: OwnerRecord | null,
  folders: string[],
  platform: NodeJS.Platform = process.platform,
): string[] {
  const sockets = [owner?.socketPath, preferred, ...folders.map((dir) => runtimeSocket(userData, platform, dir))]
  return [...new Set(sockets.filter((path): path is string => !!path))]
}

/**
 * The socket the running service answers on, from file checks alone: the one its owner lock names, else this
 * profile's own, else one an older release left in another temp folder. With none there, this profile's own.
 */
export function resolveServiceSocket(
  userData: string,
  preferred: string,
  deps: {
    owner?: () => OwnerRecord | null
    folders?: () => string[]
    present?: (path: string) => boolean
    platform?: NodeJS.Platform
  } = {},
): string {
  const platform = deps.platform ?? process.platform
  const present = deps.present ?? ((path: string) => existsSync(path) && !foreignSocket(path))
  const owner = (deps.owner ?? (() => liveOwner(userData)))()
  // A pipe's name does not follow the temp folder; only a service started with its own RAMU_SOCKET is elsewhere.
  if (platform === 'win32') return owner?.socketPath || preferred
  if (owner?.socketPath && present(owner.socketPath)) return owner.socketPath
  if (present(preferred)) return preferred
  const sockets = serviceSockets(
    userData,
    preferred,
    null,
    (deps.folders ?? (() => socketFolders(platform)))(),
    platform,
  )
  return sockets.find(present) ?? preferred
}

/** Asks one socket for the service's status, briefly, on a fresh connection. */
export async function probeSocket(socketPath: string, timeoutMs = 3000): Promise<Probe> {
  forgetHostSocket({ kind: 'socket', path: socketPath })
  try {
    const status = await runtimeInvoke(socketPath, 'background.status', [], { timeoutMs })
    return { kind: 'answers', pid: status?.pid ?? null, version: status?.version ?? null }
  } catch (error) {
    if ((error as { status?: number }).status === 426) return { kind: 'refuses' }
    const code = (error as NodeJS.ErrnoException).code ?? ''
    return ['ECONNREFUSED', 'ENOENT', 'ENOTSOCK'].includes(code) ? { kind: 'absent' } : { kind: 'silent' }
  } finally {
    forgetHostSocket({ kind: 'socket', path: socketPath })
  }
}

/**
 * The service running on this profile, whichever release it is and wherever its socket is, or null when none runs. A
 * service that turns this client away, or does not answer, is still found through its owner lock, so it can be
 * stopped by its process ID.
 */
export async function findRunningService(
  userData: string,
  preferred: string,
  deps: {
    owner?: () => OwnerRecord | null
    folders?: () => string[]
    probe?: (socketPath: string) => Promise<Probe>
    platform?: NodeJS.Platform
  } = {},
): Promise<RunningService | null> {
  const platform = deps.platform ?? process.platform
  const owner = (deps.owner ?? (() => liveOwner(userData)))()
  const probe = deps.probe ?? probeSocket
  const folders = (deps.folders ?? (() => socketFolders(platform)))()
  let unanswered: string | null = null
  for (const socketPath of serviceSockets(userData, preferred, owner, folders, platform)) {
    const seen = await probe(socketPath)
    if (seen.kind === 'answers')
      return {
        socketPath,
        pid: seen.pid ?? owner?.pid ?? null,
        version: seen.version ?? owner?.version ?? null,
        answers: true,
      }
    if (seen.kind !== 'absent') unanswered ??= socketPath
  }
  if (!owner && !unanswered) return null
  return {
    socketPath: unanswered ?? (owner?.socketPath || null),
    pid: owner?.pid ?? null,
    version: owner && owner.version !== 'unknown' ? owner.version : null,
    answers: false,
  }
}

export interface StopDeps {
  invoke: (socketPath: string, method: string) => Promise<unknown>
  probe: (socketPath: string) => Promise<Probe>
  alive: (pid: number) => boolean
  signal: (pid: number) => void
  sleep: (ms: number) => Promise<void>
  now: () => number
}

/**
 * Whether a process still runs. One that has exited stays listed until the app that started it collects it, which an
 * app that is stuck or showing a system dialog does not do, so such a leftover does not count.
 */
export function stillRunning(pid: number, platform: NodeJS.Platform = process.platform): boolean {
  if (!processAlive(pid)) return false
  if (platform === 'win32') return true
  try {
    return !execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 })
      .trim()
      .startsWith('Z')
  } catch {
    // It may have gone between the two looks; without `ps` the first one stands.
    return processAlive(pid)
  }
}

const defaultStopDeps: StopDeps = {
  invoke: (socketPath, method) => runtimeInvoke(socketPath, method, [], { timeoutMs: 10_000 }),
  probe: (socketPath) => probeSocket(socketPath, 1000),
  alive: stillRunning,
  signal: (pid) => process.kill(pid, 'SIGTERM'),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
}

/**
 * Stops a running service and waits until it has exited. It is asked first; one that turns the request away or cannot
 * be reached gets SIGTERM, which every release answers by stopping as a restart does, so its unfinished threads
 * resume. `stop` also records that the person stopped it, so the app does not start it again on its own.
 */
export async function stopRunningService(
  userData: string,
  service: RunningService,
  action: 'stop' | 'restart',
  timeoutMs = 120_000,
  overrides: Partial<StopDeps> = {},
): Promise<'asked' | 'signalled'> {
  const deps = { ...defaultStopDeps, ...overrides }
  let how: 'asked' | 'signalled' | null = null
  if (service.answers && service.socketPath)
    try {
      await deps.invoke(service.socketPath, `background.${action}`)
      how = 'asked'
    } catch {}
  if (!how) {
    if (!service.pid) throw new Error('The running Ramu service could not be reached, and its process is unknown.')
    if (action === 'stop')
      try {
        writeFileSync(join(userData, 'background.stopped'), String(Date.now()))
      } catch {}
    try {
      deps.signal(service.pid)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
    how = 'signalled'
  }
  const deadline = deps.now() + timeoutMs
  for (;;) {
    // The process going away is what counts; without its ID, its socket no longer taking connections does.
    const gone = service.pid
      ? !deps.alive(service.pid)
      : !service.socketPath || (await deps.probe(service.socketPath)).kind === 'absent'
    if (gone) return how
    if (deps.now() > deadline)
      throw new Error('The Ramu service is still stopping its running agents. Try again in a moment.')
    await deps.sleep(250)
  }
}

/** How to start a service from an app's bundled runtime. */
export interface ServiceLaunch {
  executable: string
  daemonPath: string
  userData: string
  socketPath: string
  appVersion: string
  env?: Record<string, string>
}

/**
 * Starts a service detached from this process, logging to the profile's background log. It runs the bundled daemon
 * under the app's own executable as Node. Returns whether the process has exited yet, for a caller waiting on it.
 */
export function launchService(launch: ServiceLaunch): () => boolean {
  const log = openSync(join(launch.userData, 'background.log'), 'a', 0o600)
  const { RAMU_TERMINAL_COMMAND: _command, ...inherited } = process.env
  const child = spawn(launch.executable, [launch.daemonPath], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: {
      ...inherited,
      ELECTRON_RUN_AS_NODE: '1',
      RAMU_APP_VERSION: launch.appVersion,
      RAMU_USER_DATA: launch.userData,
      RAMU_SOCKET: launch.socketPath,
      // A test run's service follows the process that first started it, even if that is gone before it is up.
      ...(inherited.RAMU_E2E_HEADLESS === '1' && !inherited.RAMU_EXIT_WITH_PID
        ? { RAMU_EXIT_WITH_PID: String(process.pid) }
        : {}),
      ...launch.env,
    },
  })
  let exited = false
  child.on('error', () => (exited = true))
  child.on('exit', () => (exited = true))
  child.unref()
  closeSync(log)
  return () => exited
}

/**
 * The socket the desktop app gives the service it starts. On macOS the app runs with the per-user temp folder launchd
 * hands out, which a shell's TMPDIR may not match.
 */
export function appServiceSocket(userData: string, platform: NodeJS.Platform = process.platform): string {
  return runtimeSocket(userData, platform, (platform === 'darwin' ? darwinUserTemp() : null) ?? tmpdir())
}
