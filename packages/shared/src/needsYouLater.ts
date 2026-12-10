/**
 * Later in Needs you: the person puts one item away until tomorrow, until it changes, or until a date, and it comes back
 * on its own. Each host keeps its own Later list, and every device applies it, so an item put away on the phone is gone
 * from the desktop too. Putting the same kind of thing away again teaches a rule (see `goneQuiet.ts`) listed in Learned.
 */
import type { NotUrgentTarget } from './goneQuiet'

const DAY = 86_400_000

/** How long an item stays in Later. */
export type LaterChoice = { kind: 'tomorrow' } | { kind: 'change' } | { kind: 'date'; at: number }

/** One item the person put away. */
export interface LaterEntry {
  id: string
  /** The item's stable key (see `laterKey`), the same on every device. */
  key: string
  /** What the item was called, so Later reads without the item itself. */
  title: string
  /** When it comes back; null when it comes back once it changes. */
  until: number | null
  /** What the item looked like when put away; it comes back once that differs. */
  fingerprint: string
  createdAt: number
  /** The item's kind and place, so putting the same kind away again can teach a rule. */
  target?: NotUrgentTarget
}

/** What a device sends to put an item away. */
export interface LaterRequest {
  key: string
  title: string
  until: number | null
  fingerprint: string
  target?: NotUrgentTarget
}

/** Later entries a host keeps at most. */
export const MAX_LATER = 300
/** An item put away until it changes comes back after this long even if it never changed. */
export const LATER_CHANGE_MS = 30 * DAY
/** Putting the same kind of item away this many times within `LATER_LEARN_WINDOW_MS` becomes a rule in Learned. */
export const LATER_LEARN_AFTER = 2
export const LATER_LEARN_WINDOW_MS = 30 * DAY

/** When an item put away now comes back: 09:00 tomorrow on this device's clock, the chosen day's 09:00, or never by time. */
export function laterUntil(choice: LaterChoice, now: number): number | null {
  if (choice.kind === 'change') return null
  const day = new Date(choice.kind === 'date' ? choice.at : now + DAY)
  day.setHours(9, 0, 0, 0)
  return day.getTime()
}

/** The stable key of a Needs you item, by what it is. */
export const laterKey = {
  thread: (taskId: string, kind: string) => `thread:${taskId}:${kind}`,
  quiet: (id: string) => `quiet:${id}`,
  notice: (id: string) => `notice:${id}`,
  held: (taskId: string) => `held:${taskId}`,
  stranded: (hostId: string, taskId: string) => `stranded:${hostId}:${taskId}`,
  memory: () => 'memory',
  disk: () => 'disk',
  processor: () => 'processor',
}

/** Whether an entry still holds its item away: its time has not come, or the item has not changed. */
export function laterHolds(entry: LaterEntry, fingerprint: string, now: number): boolean {
  if (entry.until !== null) return now < entry.until
  return entry.fingerprint === fingerprint && now - entry.createdAt < LATER_CHANGE_MS
}

/** The entry holding an item away now, if any. */
export const laterEntryFor = (entries: readonly LaterEntry[], key: string, fingerprint: string, now: number) =>
  entries.find((entry) => entry.key === key && laterHolds(entry, fingerprint, now))

/** Entries still worth keeping: timed ones not yet due, and until-it-changes ones younger than `LATER_CHANGE_MS`. */
export const liveLater = (entries: readonly LaterEntry[], now: number) =>
  entries.filter((entry) => (entry.until !== null ? now < entry.until : now - entry.createdAt < LATER_CHANGE_MS))

/** A predicate every device applies to its Needs you items, from each reachable host's Later list. */
export function laterPredicate(hosts: { computerId: string; later?: readonly LaterEntry[] }[], now: number) {
  const by = new Map(hosts.map((entry) => [entry.computerId, entry.later ?? []]))
  return (computerId: string, key: string, fingerprint: string) =>
    !!laterEntryFor(by.get(computerId) ?? [], key, fingerprint, now)
}

/** When an entry comes back, in English with placeholders, for the caller's `t()`. `{0}` is the date. */
export function laterUntilText(entry: Pick<LaterEntry, 'until'>, now: number): { text: string; date?: number } {
  if (entry.until === null) return { text: 'Until it changes' }
  const tomorrow = new Date(now + DAY)
  const until = new Date(entry.until)
  if (until.toDateString() === tomorrow.toDateString()) return { text: 'Until tomorrow' }
  return { text: 'Until {0}', date: entry.until }
}
