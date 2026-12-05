// Routines started by an event from a connected service: a Linear issue assigned to the person, a review requested from
// them on GitHub. The host lists what each service shows now every minute or two, with the saved sign-in and no model,
// and hands it to the routine service, which starts a run for each item it has not seen before.
import { CONNECTOR_EVENTS, type TriggerNeed, type TriggerState } from '@ramu/shared/routineTriggers'
import type { ConnectorTrigger, Routine } from '@ramu/shared/types'
import type { ConnectorItem, RoutineService } from './routines'

export interface ConnectorTriggerHost {
  /** Whether what a trigger needs is connected on this host. */
  connected(need: TriggerNeed): boolean | Promise<boolean>
  /** Whether this host can watch the event: mail and calendar wait for a connector that reports them. */
  watches(event: ConnectorTrigger['event']): boolean
  /** What the rule's service lists now; throws when the service could not be read. */
  items(rule: ConnectorTrigger, routine: Routine): Promise<ConnectorItem[]>
}

/** Soon enough to feel prompt, rare enough for each service's rate limits. */
export const CONNECTOR_POLL_MS = 90_000

export class ConnectorTriggers {
  private polling: Promise<void> | null = null
  private stopping = false
  private lastPoll = 0

  constructor(
    private readonly routines: RoutineService,
    private readonly host: ConnectorTriggerHost,
    private readonly interval = CONNECTOR_POLL_MS,
  ) {}

  /** Where each need stands here: ready, waiting for its connector, or connected with nothing watching it yet. */
  async states(): Promise<Record<TriggerNeed, TriggerState>> {
    const needs = [...new Set(Object.values(CONNECTOR_EVENTS).map((event) => event.needs))]
    const watched = new Set(
      (Object.keys(CONNECTOR_EVENTS) as ConnectorTrigger['event'][])
        .filter((event) => this.host.watches(event))
        .map((event) => CONNECTOR_EVENTS[event].needs),
    )
    const entries = await Promise.all(
      needs.map(async (need) => {
        const connected = await Promise.resolve(this.host.connected(need)).catch(() => false)
        const state: TriggerState = !connected ? 'set-up' : watched.has(need) ? 'ready' : 'not-watched'
        return [need, state] as const
      }),
    )
    return Object.fromEntries(entries) as Record<TriggerNeed, TriggerState>
  }

  /** Called on the host's frequent timer; looks only once `interval` has passed since the last look. */
  tick(now = Date.now()): Promise<void> {
    if (this.polling) return this.polling
    if (this.stopping || now - this.lastPoll < this.interval) return Promise.resolve()
    this.lastPoll = now
    this.polling = this.poll(now).finally(() => {
      this.polling = null
    })
    return this.polling
  }

  /** One look for every active connector routine. Routines with the same rule share one read. */
  async poll(now = Date.now()): Promise<void> {
    const reads = new Map<string, Promise<ConnectorItem[]>>()
    for (const routine of this.routines.list()) {
      if (this.stopping) return
      const rule = routine.rule
      if (rule.kind !== 'connector' || routine.state !== 'active' || !this.host.watches(rule.event)) continue
      const key = `${routine.projectId}\n${JSON.stringify(rule)}`
      let read = reads.get(key)
      if (!read) {
        read = this.host.items(rule, routine)
        reads.set(key, read)
      }
      try {
        this.routines.connectorItems(routine.id, await read, now)
      } catch (error) {
        console.error('Connector routines:', error instanceof Error ? error.message : error)
      }
    }
  }

  async stop(): Promise<void> {
    this.stopping = true
    await this.polling
  }
}
