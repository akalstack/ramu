import type { AgentEvent } from '@ramu/shared/types'

/** A thread that is not on screen needs only its state, questions and end at once; what streams can wait. */
const HIDDEN_WAIT_MS = 2_000
/** While another app is in front, a reply is glanced at rather than read along, and each redraw costs the same. */
const BEHIND_WAIT_MS = 150

/**
 * Longest a streamed event waits to be shown, in ms, so a burst rebuilds the transcript once, not once per event. The
 * reply itself is read as it is written; reasoning and tool steps can come twenty times a second and wait longer.
 * Null: shown at once, as a sent message must replace its pending bubble in the same frame. A thread that is not
 * `shown` waits longer, and catches up before it is next drawn. `front` is whether the window is the one in use.
 */
export function streamWait(kind: AgentEvent['kind'], shown: boolean, front = true): number | null {
  const wait = kind === 'text' ? 33 : ['thinking', 'tool-use', 'tool-result'].includes(kind) ? 100 : null
  if (wait === null) return null
  if (!shown) return HIDDEN_WAIT_MS
  return front ? wait : BEHIND_WAIT_MS
}

/** Whether two maps hold the same entries in the same order. */
export function sameRows<Key, Value>(a: ReadonlyMap<Key, Value>, b: ReadonlyMap<Key, Value>): boolean {
  if (a.size !== b.size) return false
  const other = b.entries()
  for (const [key, value] of a) {
    const [otherKey, otherValue] = other.next().value!
    if (key !== otherKey || value !== otherValue) return false
  }
  return true
}

/**
 * A chat's rows as the list the transcript reads, in host order, and each event's sequence. Streaming replaces the
 * newest rows and adds rows after them, so only those are put in; anything else (a row removed, a read from the host,
 * a row out of order) sorts every row again.
 */
export function createRowList() {
  let events: AgentEvent[] = []
  let sequences = new Map<AgentEvent, number>()
  let order: number[] = []
  let at = new Map<number, number>()
  const set = new Set<number>()
  let whole = true
  const sortAll = (rows: ReadonlyMap<number, { event: AgentEvent }>) => {
    order = [...rows.keys()].sort((a, b) => a - b)
    at = new Map(order.map((seq, index) => [seq, index]))
    events = order.map((seq) => rows.get(seq)!.event)
    sequences = new Map(order.map((seq, index) => [events[index]!, seq]))
  }
  return {
    /** The row at `seq` was added or replaced. */
    set: (seq: number) => void set.add(seq),
    /** Rows changed some other way: the next read sorts them all again. */
    reset: () => void (whole = true),
    /** The rows as of now: new objects only when something changed since the last read. */
    read(rows: ReadonlyMap<number, { event: AgentEvent }>) {
      const added = [...set].filter((seq) => !at.has(seq)).sort((a, b) => a - b)
      const inOrder = !added.length || added[0]! > (order.at(-1) ?? -Infinity)
      if (whole || !inOrder || [...set].some((seq) => !rows.has(seq))) sortAll(rows)
      else if (set.size) {
        events = events.slice()
        sequences = new Map(sequences)
        for (const seq of set) {
          const index = at.get(seq)
          if (index === undefined) continue
          sequences.delete(events[index]!)
          events[index] = rows.get(seq)!.event
          sequences.set(events[index], seq)
        }
        for (const seq of added) {
          at.set(seq, events.length)
          order.push(seq)
          events.push(rows.get(seq)!.event)
          sequences.set(events.at(-1)!, seq)
        }
      }
      whole = false
      set.clear()
      return { events, sequences }
    },
  }
}

/** One refresh for all that waits, by the soonest any of it must be shown. `refresh` cancels what is pending. */
export function createStreamRefresh(refresh: () => void, now: () => number = Date.now) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
    due = Infinity
  }
  return {
    cancel,
    pending: () => timer !== undefined,
    within(wait: number) {
      const at = now() + wait
      if (at >= due) return
      cancel()
      due = at
      timer = setTimeout(refresh, wait)
    },
  }
}
