// Tools reach other hosts without a desktop app open: this host offers the tools it keeps on other hosts to each host
// it has added for agents, over that pairing. The other host keeps only what is meant for it, waiting for a review.
import { z } from 'zod'
import type { AgentHostSummary } from '@ramu/shared/types'
import type { ToolOffer } from '@ramu/shared/toolSync'
import { hostDisplayName } from './remote/hostName'
import { dropChanges, pendingChanges } from './awayChanges'
import { recogniseHost, toolOffer, type ToolSources } from './toolSync'

/** Often enough that a host that was asleep gets the tools soon after it wakes. */
const EVERY_MS = 30 * 60_000
/** Changes come in bursts (a connector adds its servers and skills); one offer follows the last of them. */
const SETTLE_MS = 5_000

const answer = z.object({
  hostId: z.string().min(1).max(200),
  hostName: z.string().max(200),
  received: z.number().int().nonnegative(),
  /** The changes that host has now, by id; absent from one too old to take any. */
  changes: z.array(z.string().max(100)).max(300).optional(),
})

export interface ToolDeliveryHosts {
  list(): AgentHostSummary[]
  invoke(id: string, method: string, args: unknown[]): Promise<unknown>
}

export function startToolDelivery(sources: ToolSources, hosts: ToolDeliveryHosts, changed: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let again = false
  const run = async () => {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      const kept = toolOffer(sources)
      const pending = pendingChanges(sources.workspace)
      if (!kept && !pending.length) return
      const base: ToolOffer = kept ?? { from: hostDisplayName(), tools: [], removed: [] }
      for (const host of hosts.list()) {
        const changes = pending.filter((change) => change.to.hostId === host.hostId)
        if (!kept && !changes.length) continue
        try {
          const offer = async (given: ToolOffer) =>
            answer.parse(await hosts.invoke(host.id, 'hostTools.offer', [given]))
          const reply = await offer(changes.length ? { ...base, changes } : base)
          let taken = reply.changes ?? []
          // An older host takes only new tools, as any tool sent for a review there. The rest waits for its update.
          const adds = changes.filter((change) => change.want.do === 'add')
          if (!reply.changes && adds.length) {
            await offer({
              ...base,
              tools: adds.flatMap(({ want }) =>
                want.do === 'add' ? [{ tool: want.tool, availability: { all: true as const } }] : [],
              ),
              removed: [],
            })
            taken = adds.map((change) => change.id)
          }
          const dropped = dropChanges(sources.workspace, taken)
          if (recogniseHost(sources.workspace, reply) || dropped) changed()
        } catch {
          // Asleep, offline, or Agents turned off for this host there: the next offer tries again.
        }
      }
    } finally {
      running = false
      if (again) {
        again = false
        schedule()
      }
    }
  }
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), SETTLE_MS)
    timer.unref?.()
  }
  const interval = setInterval(() => void run(), EVERY_MS)
  interval.unref?.()
  schedule()
  return {
    /** Something that changes what travels changed here: offer again once it settles. */
    changed: schedule,
    stop: () => {
      clearTimeout(timer)
      clearInterval(interval)
    },
  }
}
