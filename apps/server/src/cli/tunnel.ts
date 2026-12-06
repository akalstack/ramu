// `ramu tunnel`: reach this host from anywhere through a tunnel Ramu runs.
import { spinner } from '@clack/prompts'
import { recommendRoutes, type LinkStatus, type RouteKind } from '@ramu/shared/ramuLink'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { call, fail, interactive, leaf, sleep } from './shared'

/** What to do instead while Ramu Link cannot be had, one line each. */
const ROUTE_HINTS: Record<RouteKind, string> = {
  link: 'ramu tunnel link          Ramu Link, once a slot is free',
  tailscale: 'ramu tunnel tailscale     Tailscale Funnel (installed here; private and stable)',
  'own-relay': 'ramu tunnel link <relay>  Your own relay on your Cloudflare account (apps/link)',
  quick: 'ramu tunnel quick         Cloudflare quick tunnel (temporary address, changes on restart)',
  ngrok: 'ramu tunnel ngrok         ngrok (installed here)',
  'install-tailscale': 'Install Tailscale on this host and your devices: https://tailscale.com/download',
}

function linkLine(link: LinkStatus): string {
  if (link.state === 'waitlisted')
    return `Ramu Link is full right now. This host is number ${link.position ?? '?'} in line and switches on its own when a slot frees.`
  if (link.state === 'suspended')
    return `Ramu Link reached this month's traffic limit and is paused until ${new Date(link.until ?? 0).toLocaleDateString()}.`
  if (link.state === 'taken') {
    const holders = link.holders?.length ? link.holders.map((held) => held.name).join(', ') : link.takenBy
    return `Your Ramu account's links are all in use (${holders ?? 'another host'}). Run ramu tunnel release on one of them, or give one back in Settings → Hosts and phones on a desktop.`
  }
  if (link.state === 'signed-out')
    return 'Ramu Link needs the Ramu account. Run ramu account login, then ramu tunnel link.'
  return `Ramu Link is unavailable${link.reason ? `: ${link.reason}` : ''}.`
}

const KINDS = ['link', 'quick', 'tailscale', 'ngrok', 'off', 'release'] as const
type Kind = (typeof KINDS)[number]
const TOOL = { link: 'cloudflared', quick: 'cloudflared', tailscale: 'tailscale', ngrok: 'ngrok' } as const

export const tunnelCommand = leaf('tunnel', {
  meta: {
    name: 'tunnel',
    description: 'Reach this host from anywhere through a tunnel Ramu runs; alone, shows its state',
  },
  args: {
    kind: {
      type: 'positional',
      required: false,
      description:
        'link (Ramu Link, or your own relay), quick (Cloudflare, no account), tailscale, ngrok, off, or release (gives the Ramu Link slot back)',
    },
    target: {
      type: 'positional',
      required: false,
      valueHint: 'relay|domain',
      description: 'link: your own relay; ngrok: your static domain',
    },
  },
  run: async ({ args }) => {
    const kind = args.kind as Kind | undefined
    if (kind && !KINDS.includes(kind)) fail(`Unknown tunnel "${kind}". Use ${KINDS.join(', ')}.`)
    if (args.target && kind !== 'link' && kind !== 'ngrok')
      fail('Only link (a relay) and ngrok (a domain) take an address.')
    const extra = args.target ? (kind === 'ngrok' ? { domain: args.target } : { relay: args.target }) : {}
    let status =
      kind === 'release'
        ? await call<NetworkStatus>('network.releaseLink')
        : kind
          ? await call<NetworkStatus>('network.setTunnel', [kind === 'off' ? null : { kind, ...extra }])
          : await call<NetworkStatus>('network.status')
    // The address arrives once the tool has connected, usually within a few seconds.
    if (kind && kind !== 'off' && status.tunnel?.state === 'starting') {
      const progress = interactive() ? spinner() : null
      progress?.start('Connecting the tunnel')
      for (let wait = 0; status.tunnel?.state === 'starting' && wait < 30; wait++) {
        await sleep(500)
        status = await call<NetworkStatus>('network.status')
      }
      progress?.stop(status.tunnel?.state === 'running' ? 'Connected' : 'Done')
    }
    const tunnel = status.tunnel
    const link = tunnel?.choice?.kind === 'link' ? tunnel.link : null
    if (tunnel && link && link.state !== 'active') {
      console.log(linkLine(link))
      const others = recommendRoutes({
        link,
        pool: tunnel.pool ?? null,
        signedIn: link.state !== 'signed-out',
        tools: tunnel.tools,
      })
        .filter((option) => option.kind !== 'link')
        .map((option) => ROUTE_HINTS[option.kind])
      if (others.length) console.log(`Meanwhile:\n${others.map((hint) => `  ${hint}`).join('\n')}`)
    } else if (kind === 'release') console.log('Ramu Link released. Devices reach this host on your network or VPN.')
    else if (!tunnel?.choice) console.log('No tunnel. Devices reach this host on your network or VPN.')
    else if (tunnel.state === 'running') console.log(`Reachable at ${tunnel.url}. Pair a device with ramu pair.`)
    else if (tunnel.state === 'missing')
      console.log(`${TOOL[tunnel.choice.kind]} is not installed. Install it, then run this again.`)
    else console.log(`Tunnel ${tunnel.state}${tunnel.error ? `: ${tunnel.error}` : ''}`)
  },
})
