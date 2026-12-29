// `ramu pair`: a one-time code and link for another device, and answers to nearby devices' requests.
import { confirm, isCancel } from '@clack/prompts'
import { runtimeInvoke } from '@ramu/client-runtime'
import { encodePairLink, parseRemoteUrl } from '@ramu/contracts'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { pairBrowserLink } from '@ramu/shared/pairingOffer'
import { DeviceStore, PAIRING_TTL_MS } from '../remote/devices'
import { candidateUrls } from '../remote/network'
import { config, fail, interactive, invoke, leaf, sleep, tryInvoke } from './shared'

const role = {
  type: 'enum',
  options: ['owner', 'viewer'] as ['owner', 'viewer'],
  default: 'owner' as const,
  description: 'owner has full control; viewer only watches',
}

export const pairCommand = leaf('pair', {
  meta: {
    name: 'pair',
    description: 'Create a one-time code and link to pair another device (valid 10 minutes, works once)',
  },
  args: {
    url: { type: 'string', valueHint: 'address', description: 'The address the other device should use' },
    role: { ...role, type: 'enum' },
    json: {
      type: 'boolean',
      description:
        'Print { offerId, code, expiresAt, urls, links, browserLink, listening }, or with --requests the list',
    },
    requests: { type: 'boolean', description: 'List the devices and hosts waiting to be allowed, with their codes' },
    approve: { type: 'string', valueHint: 'code', description: 'Allow the request that shows this code' },
    deny: { type: 'string', valueHint: 'code', description: 'Decline the request that shows this code' },
  },
  run: async ({ args }) => {
    if (args.approve && args.deny) fail('Use --approve or --deny, not both.')
    if (args.requests) {
      const requests = await waitingRequests()
      if (args.json) console.log(JSON.stringify(requests))
      else if (!requests.length) console.log('No device or host is waiting.')
      else for (const request of requests) console.log(`${request.code}  ${requestSummary(request)}`)
      return
    }
    if (args.approve) {
      const request = findRequest(await waitingRequests(), args.approve)
      await invoke('network.approveRequest', [request.id, args.role, true])
      if (request.kind === 'host')
        console.log('Linked. Its agents can start threads here, and read one when given its link.')
      else console.log(args.role === 'viewer' ? 'Paired, view only.' : 'Paired, with full access.')
      return
    }
    if (args.deny) {
      await invoke('network.denyRequest', [findRequest(await waitingRequests(), args.deny).id])
      console.log('Declined.')
      return
    }
    const urls = args.url ? [{ url: parseUrl(args.url), note: '' }] : await reachableUrls()
    // A running server opens the offer itself, so it also advertises nearby and accepts requests while the offer lasts.
    const running = await tryInvoke('network.pair', [args.role])
    const { code, offerId } =
      running ?? new DeviceStore(config().devicesPath, config().deviceLifetimeMs).createCode(Date.now(), args.role)
    const expiresAt = running?.expiresAt ?? Date.now() + PAIRING_TTL_MS
    // The running service knows the key; without it the link pairs as before.
    const key = running?.sealKey
    const links = urls.map(({ url }) => encodePairLink({ url, code, expiresAt, ...(key ? { key } : {}) }))
    const browserLink =
      running &&
      pairBrowserLink({ ...running, urls: urls.map(({ url, note }) => ({ url, interface: note ? 'tunnel' : '' })) })
    if (args.json) {
      const status = await tryInvoke('background.status')
      console.log(
        JSON.stringify({
          offerId,
          code,
          expiresAt,
          urls: urls.map(({ url }) => url),
          links,
          browserLink,
          listening: status?.listening ?? null,
        }),
      )
      return
    }
    console.log(`Pairing code  ${code}   (works once, expires in ${Math.round(PAIRING_TTL_MS / 60000)} minutes)\n`)
    console.log(`The other device must reach this host at${urls.length > 1 ? ' one of' : ''}:`)
    for (const { url, note } of urls) console.log(`  ${url}${note}`)
    console.log(`\nOr open this link on a device that has Ramu:\n  ${links[0]}`)
    if (browserLink) console.log(`\nOr open this link in a browser, with nothing to install:\n  ${browserLink}`)
    console.log(
      `\nA script on this host’s own network can send the code to <address>/pair, which returns its own token:\n  curl -s -X POST <address>/pair -H 'Content-Type: application/json' -d '{"code":"${code}","name":"My laptop"}'`,
    )
    if (running && interactive()) await answerNearby(offerId, args.role)
  },
})

type WaitingRequest = NonNullable<NetworkStatus['requests']>[number]

async function waitingRequests(): Promise<WaitingRequest[]> {
  return ((await invoke('network.status')) as NetworkStatus).requests ?? []
}

/** The request the person means by the code they compared, spaced or not; an id, as older notices print, also works. */
export function findRequest(requests: WaitingRequest[], named: string): WaitingRequest {
  const digits = named.replace(/\D/g, '')
  const found = requests.filter((request) => request.id === named || request.code.replace(/\D/g, '') === digits)
  if (found.length !== 1) fail('No request shows that code. Run ramu pair --requests to see what is waiting.')
  return found[0]!
}

const requestSummary = (request: WaitingRequest) =>
  `${request.name || 'A device'} (${request.viaAccount ? 'through your Ramu account' : request.address})` +
  (request.kind === 'host'
    ? ' wants its agents to work here: start threads, and read a thread when given its link'
    : ' wants to pair')

function parseUrl(given: string): string {
  try {
    return parseRemoteUrl(given)
  } catch (error) {
    fail((error as Error).message)
  }
}

/** The addresses another device can use for this host: its tunnel first, then each network interface it listens on. */
async function reachableUrls(): Promise<{ url: string; note: string }[]> {
  const status = await tryInvoke('background.status')
  if (!status) fail('Ramu is not running. Start it with ramu up, or pass --url <address> if it is on another host.')
  const network = (await tryInvoke('network.status')) as NetworkStatus | null
  if (!status.listening && !network?.reachable)
    fail('Nothing can reach this host from another device yet. Run ramu up, or pass --url <address>.')
  let urls: { url: string; note: string }[] = []
  if (status.listening) {
    const split = status.listening.lastIndexOf(':')
    urls = candidateUrls(
      status.listening.slice(0, split),
      Number(status.listening.slice(split + 1)),
      Boolean(status.tls),
    ).map((candidate) => ({ url: candidate.url, note: `  (${candidate.interface})` }))
  }
  const tunnel = network?.publicAddress?.url
  if (tunnel) urls = [{ url: tunnel, note: '  (tunnel)' }, ...urls]
  if (!urls.length) fail('No network address found for this host. Pass --url <address>.')
  return urls
}

/**
 * Nearby devices that chose this host ask here; each shows a six-digit number, and only a matching one is allowed.
 * Ends when the offer is used or expires. Ctrl-C leaves the code valid until it expires.
 */
async function answerNearby(offerId: string, as: 'owner' | 'viewer') {
  console.log('\nOr choose this host under Nearby hosts on the other device. Waiting for it… (Ctrl-C to stop)')
  const answered = new Set<string>()
  for (;;) {
    const offer = await invoke('network.offer', [offerId])
    if (offer.state === 'redeemed') {
      console.log(`Paired ${offer.device?.name ?? 'the device'}.`)
      return
    }
    if (offer.state !== 'pending') {
      console.log('The pairing code expired. Run ramu pair again.')
      return
    }
    const status = (await invoke('network.status')) as NetworkStatus
    const request = status.requests?.find((entry) => !answered.has(entry.id))
    if (!request) {
      await sleep(1000)
      continue
    }
    answered.add(request.id)
    const allow = await confirm({
      message: `${requestSummary(request)} and shows ${request.code}. Allow?`,
      initialValue: false,
    })
    if (isCancel(allow)) process.exit(130)
    if (allow)
      await runtimeInvoke(config().socketPath, 'network.approveRequest', [request.id, as, true]).catch((error) =>
        console.log(error instanceof Error ? error.message : String(error)),
      )
    else await runtimeInvoke(config().socketPath, 'network.denyRequest', [request.id]).catch(() => {})
  }
}
