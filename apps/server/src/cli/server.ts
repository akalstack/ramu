// `ramu serve`, `status`, `stop` and `restart`: the server itself.
import { runtimeInvoke } from '@ramu/client-runtime'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  appServiceSocket,
  findRunningService,
  launchService,
  probeSocket,
  stopRunningService,
} from '../background/runningService'
import { pinnedRuntime } from '../background/pinnedRuntime'
import { runtimeVersion } from '../build'
import { ControlFailure, controlService } from './serviceControl'
import { config, fromApp, leaf, notRunningMessage, sleep, tryInvoke } from './shared'

export const serveCommand = leaf('serve', {
  meta: { name: 'serve', alias: 'start', description: 'Run the server in the foreground (the default command)' },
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
  args: { json: { type: 'boolean', description: 'Print { running, pid, version, listening }' } },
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

/** The app's bundled service next to this command, when the app's own runtime runs it. */
function bundledService(userData: string): ((socketPath: string) => void) | null {
  const daemonPath = join(dirname(process.argv[1] ?? ''), 'daemon.js')
  if (!fromApp() || !existsSync(daemonPath)) return null
  return (socketPath) => {
    // On Windows the app starts its service itself, the way it does at sign-in, with the environment it needs there.
    if (process.platform === 'win32') {
      const { ELECTRON_RUN_AS_NODE: _node, RAMU_TERMINAL_COMMAND: _command, ...env } = process.env
      spawn(process.execPath, ['--start-service'], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
        env: { ...env, RAMU_USER_DATA: userData },
      }).unref()
      return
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
