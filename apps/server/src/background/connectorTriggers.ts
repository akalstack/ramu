// Routines started by an event from a connected service: an issue assigned to the person in any tracker Work → Issues
// reads, a review requested from them on GitHub or GitLab, new mail, a meeting about to start. The host lists what each
// service shows now every minute or two, with the saved sign-in and no model, and hands it to the routine service, which
// starts a run for each item it has not seen before.
import type { IssueList } from '@ramu/shared/issues'
import { CONNECTOR_EVENTS, issueTrackerName, type TriggerNeed, type TriggerState } from '@ramu/shared/routineTriggers'
import type { ConnectorTrigger, Routine } from '@ramu/shared/types'
import type { ConnectorRead, RoutineService } from './routines'

/**
 * The open issues assigned to the person, from Work → Issues' list of every tracker (or the rule's one). Each tracker
 * read this time is its own source, so a tracker connected later is taken note of before it starts anything, and one
 * that could not be read starts nothing until it can.
 */
export function assignedIssues(list: IssueList, tracker?: string): ConnectorRead {
  const failed = new Set(list.errors.map((error) => error.tracker))
  const names = new Map(list.trackers.map((entry) => [entry.id, entry.name]))
  const name = (id: string) => names.get(id) ?? issueTrackerName(id)
  return {
    items: list.issues
      .filter((issue) => issue.assignedToMe && issue.state === 'open' && (!tracker || issue.tracker === tracker))
      .map((issue) => ({
        key: `${issue.tracker}:${issue.key}`,
        source: issue.tracker,
        summary: `${name(issue.tracker)} ${issue.key} · ${issue.title}`,
        fields: {
          tracker: name(issue.tracker),
          key: issue.key,
          title: issue.title,
          url: issue.url,
          status: issue.status,
          description: issue.excerpt,
        },
      })),
    sources: list.trackers.map((entry) => entry.id).filter((id) => !failed.has(id) && (!tracker || id === tracker)),
  }
}

export interface ConnectorTriggerHost {
  /** Whether what a trigger needs is connected on this host. */
  connected(need: TriggerNeed): boolean | Promise<boolean>
  /** Whether this host can watch the event. */
  watches(event: ConnectorTrigger['event']): boolean
  /** What the rule's service lists now; throws when any account it reads could not be read. */
  items(rule: ConnectorTrigger, routine: Routine): Promise<ConnectorRead>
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
    const reads = new Map<string, Promise<ConnectorRead>>()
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
