// `ramu serve`, `start`, `open`, `status`, `stop` and `restart`: the server itself, and the app around it.
import { runtimeInvoke } from '@ramu/client-runtime'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  appServiceSocket,
  findRunningService,
  launchService,
  probeSocket,
  stopRunningService,
} from '../background/runningService'
import { pinnedRuntime } from '../background/pinnedRuntime'
import { defaultUserData } from '../config'
import { runtimeVersion } from '../build'
import { installedUserService, startUserService } from '../userService'
import { ControlFailure, controlService, startService } from './serviceControl'
import { config, fail, fromApp, globals, leaf, notRunningMessage, sleep, tryInvoke } from './shared'

export const serveCommand = leaf('serve', {
  meta: { name: 'serve', description: 'Run the server in the foreground (the default command)' },
  run: async () => {
    // The server module starts itself on import and exits the process when it stops.
    await import('../index')
  },
})

/** What `status` and `up` print about how other devices reach this host. */
export function reachLines(network: NetworkStatus): string[] {
  return network.enabled
    ? [`network  ${network.listening ? 'listening' : 'starting'} on ${network.host}:${network.port}`]
    : []
}

export const statusCommand = leaf('status', {
  meta: { name: 'status', description: 'Show whether a server is running for this data directory' },
  args: { json: { type: 'boolean', description: 'Print { running, pid, version, listening, sealKey }' } },
  run: async ({ args }) => {
    const status = await runtimeInvoke(config().socketPath, 'background.status').catch(() => null)
    if (!status) {
      // One from an older release that turns this command away still runs; its owner lock says which.
      const other = await findRunningService(config().userData, config().socketPath)
      if (other) {
        console.log(
          args.json
            ? JSON.stringify({ running: true, pid: other.pid, version: other.version, answers: other.answers })
            : `running  pid ${other.pid ?? 'unknown'}  version ${other.version ?? 'unknown'}${other.answers ? '' : '  (not answering this command; ramu restart moves it to this version)'}`,
        )
        return
      }
      console.log(args.json ? JSON.stringify({ running: false }) : 'not running')
      process.exit(3)
    }
    if (args.json) {
      console.log(
        JSON.stringify({
          running: true,
          pid: status.pid,
          version: status.version ?? null,
          listening: status.listening ?? null,
          sealKey: status.sealKey ?? null,
        }),
      )
      return
    }
    console.log(
      `running  pid ${status.pid}  version ${status.version ?? 'unknown'}  protocol ${status.protocol ?? 1}${status.listening ? `  listening ${status.listening}` : ''}`,
    )
    const network = (await tryInvoke('network.status')) as NetworkStatus | null
    if (network) for (const line of reachLines(network)) console.log(line)
  },
})

const real = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * The `.app` this command runs from on macOS, when its service is inside it; null for any other copy. The two paths
 * may name the same folder through different links, so `resolve` gives each its real one.
 */
export function appBundle(
  executable: string,
  daemonPath: string,
  resolve: (path: string) => string = real,
): string | null {
  const bundle = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(resolve(executable))?.[1]
  return bundle && resolve(daemonPath).startsWith(`${bundle}/`) ? bundle : null
}

/** What `open` is given to start only the service: a second, hidden copy of the app that starts it and quits. */
export function openServiceArgs(bundle: string, userData: string): string[] {
  return ['-n', '-g', '-j', '-a', bundle, '--env', `RAMU_USER_DATA=${userData}`, '--args', '--start-service-now']
}

/** The environment the app itself is started with: none of what makes its executable run this command instead. */
function appEnvironment(): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _node, RAMU_TERMINAL_COMMAND: _command, ...env } = process.env
  return env
}

/**
 * The environment `open` runs with. It hands its own to the app it opens, so it gets what the Dock would give the app
 * and nothing of this shell's: an SSH session's variables, or the ones that make the app run this command instead.
 */
export function dockEnvironment(env: NodeJS.ProcessEnv, userTemp: string): NodeJS.ProcessEnv {
  const kept = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', '__CF_USER_TEXT_ENCODING'] as const
  return {
    ...Object.fromEntries(kept.flatMap((name) => (env[name] ? [[name, env[name]]] : []))),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: userTemp,
  }
}

/** Runs macOS's `open`; false when it could not, as when no one is logged in at the screen. */
function open(args: string[], userData: string): boolean {
  const env = dockEnvironment(process.env, dirname(appServiceSocket(userData)))
  return spawnSync('/usr/bin/open', args, { stdio: 'ignore', env }).status === 0
}

/** The app's bundled service next to this command, when the app's own runtime runs it. */
function bundledService(userData: string): ((socketPath: string) => void) | null {
  const daemonPath = join(dirname(process.argv[1] ?? ''), 'daemon.js')
  if (!fromApp() || !existsSync(daemonPath)) return null
  return (socketPath) => {
    // On Windows the app starts its service itself, the way it does at sign-in, with the environment it needs there.
    if (process.platform === 'win32') {
      spawn(process.execPath, ['--start-service-now'], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
        env: { ...appEnvironment(), RAMU_USER_DATA: userData },
      }).unref()
      return
    }
    // On macOS the app starts it too, opened the way the Dock opens it, so the service runs in the login session with
    // its keychain even when this command runs in an SSH session, which has neither.
    const bundle = process.platform === 'darwin' ? appBundle(process.execPath, daemonPath) : null
    if (bundle) {
      if (open(openServiceArgs(bundle, userData), userData)) return
      console.error(
        "ramu: no one is logged in at this Mac's screen, so the service starts in this session. Sign-ins kept in the keychain may not work until it is restarted from a logged-in session.",
      )
    }
    const pinned = pinnedRuntime(userData, daemonPath)
    launchService({
      executable: pinned.executable,
      daemonPath: pinned.daemonPath,
      userData,
      socketPath,
      appVersion: runtimeVersion(daemonPath),
      env: { RAMU_DESKTOP_APP: process.env.APPIMAGE ?? process.execPath },
    })
  }
}

/** How a command installed apart from the app starts the server: the service `ramu up` installed, else a detached `ramu serve`. */
function detachedServer(userData: string): () => void {
  return () => {
    const service = installedUserService(typeof globals['data-dir'] === 'string' ? globals['data-dir'] : undefined)
    if (service) {
      const problem = startUserService(service.path)
      if (problem) throw new ControlFailure(problem)
      return
    }
    mkdirSync(userData, { recursive: true })
    const log = openSync(join(userData, 'background.log'), 'a', 0o600)
    spawn(process.execPath, [...process.execArgv, process.argv[1] ?? '', 'serve'], {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
    }).unref()
    closeSync(log)
  }
}

/** Opens the desktop app this command came with. */
function openApp(): void {
  const daemonPath = join(dirname(process.argv[1] ?? ''), 'daemon.js')
  const bundle = appBundle(process.execPath, daemonPath)
  if (!fromApp() || (process.platform === 'darwin' && !bundle))
    fail('This ramu did not come with the Ramu app, so there is no app to open. ramu start runs the server.')
  // The app opens its own profile; only another one is named to it, in a copy of its own.
  const { userData } = config()
  const other = userData === defaultUserData() ? null : userData
  if (process.platform === 'darwin') {
    const args = [...(other ? ['-n', '--env', `RAMU_USER_DATA=${other}`] : []), '-a', bundle!]
    if (!open(args, userData))
      fail(
        "Ramu could not be opened: it needs you to be logged in at this Mac's screen. ramu start runs the background service without it.",
      )
  } else {
    if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
      fail('This session has no display to open Ramu on. ramu start runs the background service without it.')
    const { RAMU_USER_DATA: _data, ...env } = appEnvironment()
    spawn(process.env.APPIMAGE ?? process.execPath, [], {
      detached: true,
      stdio: 'ignore',
      env: other ? { ...env, RAMU_USER_DATA: other } : env,
    }).unref()
  }
  console.log('opened Ramu')
}

export const openCommand = leaf('open', {
  meta: { name: 'open', description: 'Open the Ramu desktop app, which starts its service too' },
  run: openApp,
})

export const startCommand = leaf('start', {
  meta: { name: 'start', description: 'Start the server in the background and return once it answers' },
  run: async () => {
    try {
      await bringUp((line) => console.log(line))
    } catch (error) {
      console.error(`ramu: ${error instanceof Error ? error.message : String(error)}`)
      if (bundledService(config().userData)) console.error('ramu: ramu open opens the full app instead.')
      process.exit(1)
    }
  },
})

async function bringUp(say: (line: string) => void): Promise<void> {
  const { userData, socketPath } = config()
  const app = bundledService(userData)
  await startService({
    find: () => findRunningService(userData, socketPath),
    start: (path) => {
      // Starting it takes back an earlier `ramu stop`, so the app looks after the service again.
      rmSync(join(userData, 'background.stopped'), { force: true })
      ;(app ?? detachedServer(userData))(path)
    },
    // A service its manager started listens in that session's temp folder, so every folder is looked in.
    answering: async () => {
      const seen = await findRunningService(userData, socketPath)
      return seen?.answers ? { version: seen.version } : null
    },
    // The app gives its service the socket macOS hands apps; a server started here listens on this profile's own.
    defaultSocket: app ? appServiceSocket(userData) : socketPath,
    say,
    sleep,
    now: Date.now,
    log: join(userData, 'background.log'),
  })
}

/**
 * The socket of the running service, starting it first when none runs. Progress goes to `say`, which keeps stdout
 * clean for `ramu -p`, `ramu mcp serve` and `ramu acp`.
 */
export async function ensureService(say: (line: string) => void): Promise<string> {
  const { userData, socketPath } = config()
  const running = await findRunningService(userData, socketPath)
  if (running?.answers) return running.socketPath ?? socketPath
  await bringUp(say)
  return (await findRunningService(userData, socketPath))?.socketPath ?? socketPath
}

function control(action: 'stop' | 'restart', description: string) {
  return leaf(action, {
    meta: { name: action, description },
    run: async () => {
      const { userData, socketPath } = config()
      try {
        await controlService(action, {
          find: () => findRunningService(userData, socketPath),
          stop: (service, how) => stopRunningService(userData, service, how),
          start: action === 'restart' ? bundledService(userData) : null,
          answering: async (path) => {
            const seen = await probeSocket(path, 2000)
            return seen.kind === 'answers' ? { version: seen.version } : null
          },
          defaultSocket: appServiceSocket(userData),
          say: (line) => console.log(line),
          sleep,
          now: Date.now,
          notRunning: notRunningMessage(),
        })
      } catch (error) {
        console.error(`ramu: ${error instanceof Error ? error.message : String(error)}`)
        process.exit(error instanceof ControlFailure && error.message === notRunningMessage() ? 3 : 1)
      }
    },
  })
}

export const stopCommand = control('stop', 'Stop the running server (unfinished threads are not resumed on next start)')
export const restartCommand = control('restart', 'Restart the running server (unfinished threads resume)')
