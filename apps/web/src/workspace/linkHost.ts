import { repeat } from '@ramu/shared/repeat'
import { grantActive } from '@ramu/shared/devicePermissions'
import {
  linkDirection as linkHosts,
  linkNamedHost as linkNamed,
  unlinkDirection as unlinkHosts,
  type LinkProgress,
  type LinkTransport,
} from '@ramu/shared/hostLinkFlow'
import type { KnownPeerHost } from '@ramu/shared/hostLinks'
import { invoke, invokeOn, ramu } from '../ipc'
import { ownHostId } from '../hosts'
import { onHostEvent } from './workspace'

/** How often to look again while the other host decides, for a host this window does not stream events from. */
const WAIT_POLL_MS = 4000

const isOwnHost = (id: string) => id === ownHostId()

/** One call to this window's own host or to another it is connected to. */
export const callHost = <T>(hostId: string, method: string, ...args: unknown[]) =>
  isOwnHost(hostId)
    ? (invoke as (method: string, ...args: unknown[]) => Promise<T>)(method, ...args)
    : (invokeOn as (id: string, method: string, ...args: unknown[]) => Promise<T>)(hostId, method, ...args)

const transport = (onProgress: (progress: LinkProgress) => void, signal?: AbortSignal): LinkTransport => ({
  call: callHost,
  onLinkCode: (hostId, listener) => {
    const heard = ({ listedId, code }: { listedId: string; code: string }) => listener(listedId, code)
    return isOwnHost(hostId) ? ramu.on('network:linking', heard) : onHostEvent(hostId, 'network:linking', heard)
  },
  // This computer already holds a pairing on that host, so its agents follow that pairing's Agents permission.
  ownPairing: (from, to) =>
    isOwnHost(from) && to.url && !to.local
      ? (async (url) => {
          await waitForAgents(to, onProgress, signal)
          if (signal?.aborted) throw new Error('Linking was cancelled.')
          onProgress('linking')
          const { code } = await invokeOn(to.id, 'device.agentPairing')
          return invoke('network.addAgentHost', url, code, to.name)
        })(to.url)
      : null,
})

/** The shared link flow (`hostLinkFlow`), through this window's own connections. */
export const linkDirection = (options: Omit<Parameters<typeof linkHosts>[0], 'transport'>) =>
  linkHosts({ ...options, transport: transport(options.onProgress, options.signal) })

export const linkNamedHost = (options: Omit<Parameters<typeof linkNamed>[0], 'transport'>) =>
  linkNamed({ ...options, transport: transport(options.onProgress, options.signal) })

export const unlinkDirection = (options: Omit<Parameters<typeof unlinkHosts>[0], 'transport'>) =>
  unlinkHosts({ ...options, transport: transport(() => {}) })

/** Resolves once `computer` allows Agents for this window's pairing, asking it first when nothing is pending. */
async function waitForAgents(
  computer: Pick<KnownPeerHost, 'id' | 'name'>,
  onProgress: (progress: LinkProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  const check = async () => {
    const view = await invokeOn(computer.id, 'device.permissions')
    if (grantActive(view.permissions.agents ?? undefined, Date.now())) return 'allowed' as const
    if (view.blocked?.includes('agents')) return 'declined' as const
    return view.pending.includes('agents') ? ('pending' as const) : ('none' as const)
  }
  const first = await check()
  if (first === 'allowed') return
  if (first === 'declined') throw new Error(`${computer.name} declined Agents for this computer.`)
  if (first === 'none') await invokeOn(computer.id, 'device.requestPermission', 'agents')
  onProgress('waiting')
  await new Promise<void>((resolve, reject) => {
    let done = false
    const finish = (error?: Error) => {
      if (done) return
      done = true
      stopLooking()
      stop()
      signal?.removeEventListener('abort', aborted)
      if (error) reject(error)
      else resolve()
    }
    const look = () =>
      check().then((state) => {
        if (state === 'allowed') finish()
        else if (state === 'declined') finish(new Error(`${computer.name} declined Agents for this computer.`))
      })
    const aborted = () => finish(new Error('Linking was cancelled.'))
    const stopLooking = repeat(look, WAIT_POLL_MS)
    const stop = onHostEvent(computer.id, 'device:permissions', () => void look().catch(() => {}))
    signal?.addEventListener('abort', aborted, { once: true })
    if (signal?.aborted) aborted()
  })
}
