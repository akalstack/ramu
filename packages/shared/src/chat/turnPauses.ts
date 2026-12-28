import type { AgentEvent, PauseCause, TurnPaused } from '../types'

export type TurnPause = Extract<AgentEvent, { kind: 'turn-pause' }>

/** A wait shorter than this is not worth a word beside how long the turn worked. */
const TOLD_FROM_MS = 60_000

export const NO_PAUSES: readonly TurnPause[] = []

/** `next` as the same list as `before` while it holds the same waits, so what reads it is not worked out again. */
export const keepPauses = (before: readonly TurnPause[], next: readonly TurnPause[]): readonly TurnPause[] =>
  before.length === next.length && before.every((pause, index) => pause === next[index]) ? before : next

/** The stretches in which the thread's own agent could not move, oldest first, as its host recorded them. */
export function turnPauses(events: readonly AgentEvent[]): readonly TurnPause[] {
  const found = events.filter((event): event is TurnPause => event.kind === 'turn-pause' && !event.agentId)
  return found.length ? found : NO_PAUSES
}

/** What of `from` to `to` was waited out, each moment counted once however many waits cover it. */
export function pausedWithin(
  pauses: readonly TurnPause[],
  from: number,
  to: number,
): { ms: number; person: number; other: number } {
  let person = 0
  let other = 0
  let counted = from
  for (const pause of [...pauses].sort((a, b) => a.from - b.from)) {
    const start = Math.max(counted, pause.from)
    const end = Math.min(to, pause.to ?? to)
    if (end <= start) continue
    if (pause.why === 'person') person += end - start
    else other += end - start
    counted = end
  }
  return { ms: person + other, person, other }
}

/** How a running turn that began at `from` stands: what it has waited out so far, and since when it waits now. */
export function pausedSince(pauses: readonly TurnPause[], from: number): TurnPaused | null {
  const open = pauses.findLast((pause) => pause.to === undefined)
  const until = open ? Math.max(open.from, from) : Number.POSITIVE_INFINITY
  const { ms } = pausedWithin(
    pauses.filter((pause) => pause.to !== undefined),
    from,
    until,
  )
  if (open) return { ms, since: until, why: open.why }
  return ms ? { ms } : null
}

/**
 * The clock of a running turn: it counts from `since`, its start moved on by what it waited out, or stands still at
 * `worked` while it waits.
 */
export interface WorkClock {
  since: number
  worked?: number
  why?: PauseCause
}

export function workClock(startedAt: number, paused: TurnPaused | null | undefined): WorkClock {
  const since = startedAt + (paused?.ms ?? 0)
  return paused?.since === undefined
    ? { since }
    : { since, worked: Math.max(0, paused.since - since), why: paused.why ?? 'person' }
}

/** How long the turn has worked by `now`. */
export const workedFor = (clock: WorkClock, now: number): number => clock.worked ?? Math.max(0, now - clock.since)

type Say = (text: string, values?: Record<string, string>) => string

/** "Waited for you 8h 3m": what a finished turn's time leaves out, when it was more than a minute. */
export function waitedLine(
  { person, other }: { person: number; other: number },
  say: Say,
  format: (ms: number) => string,
): string | null {
  const parts = [
    ...(person > TOLD_FROM_MS ? [say('Waited for you {0}', { 0: format(person) })] : []),
    ...(other > TOLD_FROM_MS ? [say('Paused for {0}', { 0: format(other) })] : []),
  ]
  return parts.length ? parts.join(' · ') : null
}
