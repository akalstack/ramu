import type { AgentEvent, MessageOrigin } from '../types'

/**
 * Ramu's message that the background commands a turn waited on have ended. Like the provider waking the agent when its
 * own background command or helper finishes, it only says the work can go on, so it is a step of that work, not news.
 */
export const wakeOnlyOrigin = (from: MessageOrigin | undefined): boolean =>
  from?.kind === 'ramu' && from.continues === true

/** A message that only woke the agent to carry on its work (see `wakeOnlyOrigin`). */
export const wakeOnlyMessage = (event: AgentEvent): boolean =>
  event.kind === 'user' && !event.steered && wakeOnlyOrigin(event.from)

/**
 * A wake whose commands all passed: a routine step that folds with the work around it, as a command that finished
 * well does. Ramu fills `{0}` with how many failed; a failure stays in view.
 */
export const routineWake = (from: MessageOrigin | undefined): boolean =>
  wakeOnlyOrigin(from) && from?.kind === 'ramu' && !(Number(from.values?.['0'] ?? 0) > 0)

/** One part of a turn as the person reads it: what started it, and the work and replies that followed. */
export interface ContinuedPart<T> {
  /** The message that opened the part: one steered in, or a report from another thread or Ramu; null for the first. */
  head: T | null
  items: T[]
  /**
   * Where in `items` the latest wake began, when the agent carried this part on by itself. While that wake still runs,
   * everything before it is finished work that stays folded, and only the wake's own steps show as they come.
   */
  continuedFrom?: number
}

/**
 * Which of a turn's parts work that ended at event `end` closes, by the event each part's opening message has: it goes
 * before the first message that came after it, or after them all (`heads.length`). Kept at the turn's end it slid down
 * under everything a later steer started.
 */
export function partAfter(heads: readonly (number | undefined)[], end: number): number {
  const at = heads.findIndex((seq) => seq !== undefined && seq > end)
  return at < 0 ? heads.length : at
}

/**
 * Splits a turn into the parts a person reads. A message steered in opens a part, and so does a message that brings
 * something to read (another thread's report, a check that failed). A wake that comes only from the agent's own
 * background commands or helpers finishing is the same piece of work: it stays in the part it continues, so that part
 * keeps one work row and one clock, with the new steps inside it and only the latest reply below, instead of a new
 * "Continued for" row after every command that ends.
 */
export function continuedParts<T>(
  items: readonly T[],
  is: {
    /** A message the person steered into the running turn. */
    steer: (item: T) => boolean
    /** Where the agent picked the turn up again by itself after its result. */
    resume: (item: T) => boolean
    /** A resume that is a message with something to read, which heads a part of its own. */
    heads: (item: T) => boolean
  },
): ContinuedPart<T>[] {
  const parts: ContinuedPart<T>[] = [{ head: null, items: [] }]
  for (const item of items) {
    if (is.steer(item) || (is.resume(item) && is.heads(item))) {
      parts.push({ head: item, items: [] })
      continue
    }
    const part = parts.at(-1)!
    if (is.resume(item)) part.continuedFrom = part.items.length
    part.items.push(item)
  }
  return parts
}
