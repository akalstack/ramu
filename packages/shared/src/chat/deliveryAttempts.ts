import type { DeliveryAttempt, DeliveryEntry } from '../ship'
import { deliveryLines, type DeliveryLine } from './deliveryTimeline'

/** One try at landing a delivery, as its card shows it. */
export interface DeliveryAttemptView {
  /**
   * What the try merged, as an English catalog key with `{0}`-style places: "Together", "With 3 threads", "Fix alone",
   * or "Earlier tries" for steps noted before tries were marked. Null when the delivery has had only one try.
   */
  label: { label: string; values?: Record<string, string | number> } | null
  lines: DeliveryLine[]
  /**
   * How a try a later one replaced ended, for the one line it collapses to: its last failure, else its last step.
   * Null for the newest try, whose steps stay open.
   */
  outcome: DeliveryLine | null
}

/**
 * A delivery's steps by try, oldest first: all the waiting threads together, each part while bisecting, then this
 * thread alone. Steps before the first marked try belong to it (asking and joining the line), unless they hold a
 * landing of their own from before tries were marked.
 */
export function deliveryAttempts(entries: readonly DeliveryEntry[]): DeliveryAttemptView[] {
  const groups: { attempt?: DeliveryAttempt; entries: DeliveryEntry[] }[] = []
  for (const entry of entries) {
    const last = groups.at(-1)
    if (!last) groups.push({ ...(entry.newTry ? { attempt: entry.newTry } : {}), entries: [entry] })
    else if (!entry.newTry) last.entries.push(entry)
    else if (!last.attempt && groups.length === 1 && !last.entries.some((before) => before.step === 'merging')) {
      last.attempt = entry.newTry
      last.entries.push(entry)
    } else groups.push({ attempt: entry.newTry, entries: [entry] })
  }
  if (groups.length < 2)
    return groups.map((group) => ({ label: null, lines: deliveryLines(group.entries), outcome: null }))
  return groups.map((group, index) => {
    const latest = index === groups.length - 1
    const lines = deliveryLines(group.entries, !latest)
    return {
      label: attemptLabel(group.attempt),
      lines,
      outcome: latest ? null : (lines.findLast((line) => line.state === 'failed') ?? lines.at(-1) ?? null),
    }
  })
}

function attemptLabel(attempt: DeliveryAttempt | undefined): NonNullable<DeliveryAttemptView['label']> {
  if (!attempt) return { label: 'Earlier tries' }
  const [only] = attempt.threads
  if (attempt.threads.length <= 1) return only ? { label: '{0} alone', values: { 0: only.title } } : { label: 'Alone' }
  if (attempt.bisecting) return { label: 'With {0} threads', values: { 0: attempt.threads.length } }
  return { label: 'Together' }
}
