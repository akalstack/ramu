import { grantActive } from '@ramu/shared/devicePermissions'
import type { AgentHostSummary, Computer } from '@ramu/shared/types'
import { invoke, invokeOn, ramu } from '../ipc'
import { onHostEvent } from './workspace'
import type { LinkTarget } from '../settings/agentHostLinks'

/**
 * How a link is going, for the row or card that shows it: `waiting` for the other host to allow Agents, `approve` for it
 * to allow the request showing the code.
 */
export type LinkProgress = 'linking' | 'waiting' | 'approve'

/** How often to look again while the other host decides, for a host this window does not stream events from. */
const WAIT_POLL_MS = 4000

/**
 * Links `target` for this host's agents: through this window's own pairing there when it is connected, asking that host
 * for Agents and waiting for its answer, else through the Ramu account, where a person there allows the request.
 * Resolves with the agent hosts once it is linked; rejects with the other host's reason when it declines or nothing can
 * link it.
 */
export async function linkHost(
  target: LinkTarget,
  onProgress: (progress: LinkProgress, code?: string) => void,
  signal?: AbortSignal,
): Promise<AgentHostSummary[]> {
  onProgress('linking')
  const { computer, listed } = target
  if (listed && computer?.status !== 'connected') {
    const stop = ramu.on('network:linking', ({ listedId, code }) => {
      if (listedId === listed.id) onProgress('approve', code)
    })
    try {
      return await invoke('network.linkAccountHost', listed.id)
    } finally {
      stop()
    }
  }
  if (!computer) throw new Error(`Connect to ${target.name} from this computer first, under Hosts you use.`)
  await waitForAgents(computer, onProgress, signal)
  onProgress('linking')
  const { code } = await invokeOn(computer.id, 'device.agentPairing')
  return invoke('network.addAgentHost', computer.url, code, computer.name)
}

/** Resolves once `computer` allows Agents for this window's pairing, asking it first when nothing is pending. */
async function waitForAgents(
  computer: Computer,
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
      window.clearInterval(timer)
      stop()
      signal?.removeEventListener('abort', aborted)
      if (error) reject(error)
      else resolve()
    }
    const look = () =>
      void check().then(
        (state) => {
          if (state === 'allowed') finish()
          else if (state === 'declined') finish(new Error(`${computer.name} declined Agents for this computer.`))
        },
        () => {},
      )
    const aborted = () => finish(new Error('Linking was cancelled.'))
    const timer = window.setInterval(look, WAIT_POLL_MS)
    const stop = onHostEvent(computer.id, 'device:permissions', look)
    signal?.addEventListener('abort', aborted, { once: true })
    if (signal?.aborted) aborted()
  })
}
