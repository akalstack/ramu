// `ramu serve`, `status`, `stop` and `restart`: the server itself.
import { runtimeInvoke } from '@ramu/client-runtime'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { config, leaf, notRunningMessage, tryInvoke } from './shared'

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

function control(action: 'stop' | 'restart', description: string) {
  return leaf(action, {
    meta: { name: action, description },
    run: async () => {
      try {
        await runtimeInvoke(config().socketPath, `background.${action}`)
      } catch {
        console.error(`ramu: ${notRunningMessage()}`)
        process.exit(3)
      }
      console.log(action === 'stop' ? 'stopping' : 'restarting')
    },
  })
}

export const stopCommand = control('stop', 'Stop the running server (unfinished threads are not resumed on next start)')
export const restartCommand = control('restart', 'Restart the running server (unfinished threads resume)')
