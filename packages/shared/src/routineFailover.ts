import type { AgentSettings } from './types'

/** How long a standby must have gone without reaching a routine's host before it asks others whether they can. */
export const TAKEOVER_SILENCE_MS = 10 * 60_000

/** What another linked host said when asked whether it can reach the routine's host now. */
export type WitnessAnswer = 'reached' | 'unreached' | 'no-answer'

export type TakeoverDecision =
  | { take: true }
  | {
      take: false
      /**
       * `recent`: the host was reached within the silence window. `witness-reached`: another host still reaches it, so
       * only the path between the two is down. `no-witness`: no other linked host to ask, so one host's view is not
       * enough. `isolated`: no witness answered, so this host is the one that lost its network.
       */
      reason: 'recent' | 'witness-reached' | 'no-witness' | 'isolated'
    }

/**
 * Whether a standby takes a routine over. It needs two witnesses: itself, silent for {@link TAKEOVER_SILENCE_MS}, and
 * at least one other host that answers and cannot reach the routine's host either. A host whose own network is down
 * hears from nobody, so it never takes over.
 */
export function takeoverDecision(input: {
  lastReachedAt: number
  now: number
  witnesses: WitnessAnswer[]
}): TakeoverDecision {
  if (input.now - input.lastReachedAt < TAKEOVER_SILENCE_MS) return { take: false, reason: 'recent' }
  if (input.witnesses.includes('reached')) return { take: false, reason: 'witness-reached' }
  if (!input.witnesses.length) return { take: false, reason: 'no-witness' }
  if (!input.witnesses.includes('unreached')) return { take: false, reason: 'isolated' }
  return { take: true }
}

/**
 * The occurrence a host that took a routine over runs once, or null when there is none to run: the latest one due by
 * now runs unless the old host already started it, so a run is neither doubled nor lost.
 */
export function missedRunAfterTakeover(latestDue: number | null, lastStartedDue: number | null): number | null {
  if (latestDue === null) return null
  return lastStartedDue === null || latestDue > lastStartedDue ? latestDue : null
}

/** Whether a host running a routine at `ownTerm` stops, because another host holds it at a later term. */
export const yieldsTo = (ownTerm: number, otherTerm: number): boolean => otherTerm > ownTerm

const ACCESS_ORDER: AgentSettings['access'][] = ['edits', 'auto', 'full']

/** A routine arriving from another host runs with at most the access this host allows that host. */
export function cappedAccess(
  access: AgentSettings['access'],
  ceiling: AgentSettings['access'],
): AgentSettings['access'] {
  return ACCESS_ORDER[Math.min(ACCESS_ORDER.indexOf(access), ACCESS_ORDER.indexOf(ceiling))]!
}

/**
 * The standby a routine gets: the one it names when that host is still linked, none when it names none, and otherwise
 * the first linked host that keeps working while away.
 */
export function effectiveStandby(
  named: string | null | undefined,
  linked: { hostId: string; keepsWorking: boolean }[],
): string | null {
  if (named === null) return null
  if (named !== undefined) return linked.some((host) => host.hostId === named) ? named : null
  return linked.find((host) => host.keepsWorking)?.hostId ?? null
}
