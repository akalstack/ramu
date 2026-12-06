// `ramu up`: guided setup for a command-line host, like the desktop's Devices & access page in one command.
import { confirm, isCancel, spinner } from '@clack/prompts'
import { runtimeInvoke } from '@ramu/client-runtime'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { PAIRING_TTL_MS } from '../remote/devices'
import { DEFAULT_NETWORK_PORT } from '../remote/network'
import { installUserService } from '../userService'
import { reachLines } from './server'
import { call, config, fail, fromApp, globals, interactive, leaf, sleep } from './shared'

export const upCommand = leaf('up', {
  meta: {
    name: 'up',
    description: 'Set up how other devices reach this host, keep it running as a service, and pair one',
  },
  args: {
    'private-network': {
      type: 'boolean',
      description: 'Let devices on your private network reach this host',
      negativeDescription: 'Turn network access off',
    },
    yes: {
      type: 'boolean',
      alias: 'y',
      description: 'Accept the defaults without asking (without a terminal it never asks)',
    },
  },
  run: async ({ args }) => {
    const asking = interactive() && !args.yes
    const ask = async (message: string, fallback: boolean): Promise<boolean> => {
      if (!asking) return fallback
      const answer = await confirm({ message, initialValue: fallback })
      if (isCancel(answer)) process.exit(130)
      return answer
    }
    // `--private-network` is also a global flag, so it is read from there; `--no-private-network` reaches the command.
    let wantPrivate: boolean | undefined = globals['private-network']
      ? true
      : args['private-network'] === false
        ? false
        : args.yes
          ? true
          : undefined

    const status = () => runtimeInvoke(config().socketPath, 'background.status').catch(() => null)
    let running = await status()
    // npx runs from a cache it may clear at any time, which would leave the service pointing at nothing.
    if (!running && /[\\/]_npx[\\/]/.test(process.argv[1] ?? ''))
      fail('Install Ramu first so its service has a lasting home: npm install --global @akalstack/ramu, then ramu up.')
    // The app's command runs the app's own runtime; the app keeps its service running, so it never installs a second one.
    if (!running && fromApp())
      fail('Open Ramu, or turn on Start at login in Settings > Background, then run ramu up again.')
    if (!running) {
      if (!(await ask('Ramu is not running. Keep it running in the background on this computer?', true)))
        fail('Start it with ramu serve, then run ramu up again.')
      const outcome = installUserService(
        process.argv[1] ?? '',
        typeof globals['data-dir'] === 'string' ? globals['data-dir'] : undefined,
      )
      if (!outcome.installed) fail(outcome.reason)
      console.log(`Installed ${outcome.path}`)
      const progress = interactive() ? spinner() : null
      progress?.start('Starting Ramu')
      for (let i = 0; i < 30 && !running; i++) {
        await sleep(1000)
        running = await status()
      }
      progress?.stop(running ? 'Ramu is running' : 'Ramu did not start')
      if (!running) fail('The service did not start. Check journalctl --user -u ramu or Console.app.')
    }

    let network = await call<NetworkStatus>('network.status')
    if (wantPrivate === undefined) {
      if (!asking && !network.reachable) fail('Name how devices reach this host: --private-network (or --yes).')
      wantPrivate = await ask(
        'Let devices on your private network (Tailscale, WireGuard or a LAN you trust) reach this host?',
        true,
      )
    }

    if (wantPrivate && !network.enabled) {
      if (network.source === 'command-line') fail('Network access was set with --listen; change it there.')
      network = await call<NetworkStatus>('network.configure', [
        { enabled: true, host: '0.0.0.0', port: DEFAULT_NETWORK_PORT, acceptUnencrypted: true, discoverable: false },
      ])
      console.log(`Listening on port ${network.port} for devices on your private network.`)
    } else if (!wantPrivate && network.enabled && network.source !== 'command-line')
      await call('network.configure', [{ ...network, enabled: false, acceptUnencrypted: !network.tls }])

    network = await call<NetworkStatus>('network.status')
    for (const line of reachLines(network)) console.log(line)
    if (!network.reachable) {
      console.log('Nothing can reach this host from another device yet.')
      return
    }
    const offer = await call<{ code: string; expiresAt: number; urls: { url: string; interface: string }[] }>(
      'network.pair',
    )
    console.log(
      `\nPair a device with code  ${offer.code}  (works once, expires in ${Math.round(PAIRING_TTL_MS / 60000)} minutes)`,
    )
    for (const { url, interface: via } of offer.urls) console.log(`  ${url}  (${via})`)
  },
})
