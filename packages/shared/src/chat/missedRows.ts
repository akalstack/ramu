import type { AgentEvent } from '../types'

/** What `agent.newest` answers: a thread's newest row, and how much of its newest reply is written. */
export interface NewestRows {
  seq: number
  reply?: { seq: number; length: number }
}

/** What showed that a conversation may be behind: a read that failed, a row out of turn, a turn's end, or a return. */
const MISSED_WHYS = ['failed', 'gap', 'turn', 'return'] as const
export type MissedWhy = (typeof MISSED_WHYS)[number]

/** How long after each failure a read is tried again; the last wait repeats. */
const RETRY_MS = [1_000, 3_000, 10_000, 30_000]
/** After this many failures in a row the next turn, return or reconnect starts again. */
const MAX_TRIES = 12
/** Rows that arrive out of order settle within this. */
export const GAP_MS = 500
/** The rows of a turn's end are written and sent within this. */
const TURN_MS = 1_500
/** Coming back to a window over and over asks this often at most. */
const RETURN_EVERY_MS = 10_000

/** Whether rows held here end before the host's: a newer row there, or more of the newest reply. */
export function behindHost(rows: ReadonlyMap<number, { event: AgentEvent }>, lastSeq: number, host: NewestRows) {
  if (host.seq > lastSeq) return true
  const held = host.reply && rows.get(host.reply.seq)?.event
  return held?.kind === 'text' && held.text.length < host.reply!.length
}

export interface MissedRowsDeps {
  /** Whether the host is ahead of what is held; asked before a read when nothing yet says a row is missing. */
  behind(): Promise<boolean>
  /** Reads what is missing (after a failed read, all of what that one read) and answers how many rows it brought. */
  read(why: MissedWhy): Promise<number>
  /** Not now: the thread is not on screen or its host is away, and coming back reads it. */
  idle(): boolean
  /** Told when a read did bring rows that should have been here already. */
  found(why: MissedWhy, rows: number): void
}

/**
 * Keeps an open conversation level with its host. Live events carry it; this notices when one did not arrive and reads
 * what is missing, trying again after a failure. While nothing is missing it costs one small question a turn.
 */
export function createMissedRows(deps: MissedRowsDeps, now: () => number = Date.now) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  let next: { why: MissedWhy; sure: boolean } | null = null
  let running = false
  let stopped = false
  let failures = 0
  let returnedAt = -Infinity

  const plan = (wait: number, why: MissedWhy, sure: boolean) => {
    if (stopped) return
    // What is known to be missing is read without asking first.
    next = next && (next.sure || !sure) ? next : { why, sure }
    const at = now() + wait
    if (running || at >= due) return
    clearTimeout(timer)
    due = at
    timer = setTimeout(() => void run(), wait)
  }
  const run = async () => {
    due = Infinity
    timer = undefined
    const asked = next
    next = null
    if (!asked) return
    if (deps.idle()) {
      // Coming back asks at once, however lately it last did.
      returnedAt = -Infinity
      return
    }
    running = true
    let wait = 0
    try {
      if (asked.sure || (await deps.behind())) {
        const rows = stopped ? 0 : await deps.read(asked.why)
        if (rows && !stopped) deps.found(asked.why, rows)
      }
      failures = 0
    } catch {
      if (++failures <= MAX_TRIES) {
        wait = RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]!
        next ??= asked
      }
    } finally {
      running = false
      if (next) plan(wait, asked.why, asked.sure)
    }
  }
  return {
    /** A read of the conversation failed. */
    failed() {
      failures = 1
      plan(RETRY_MS[0]!, 'failed', true)
    },
    /** A row came that does not follow the last one held. */
    gap: () => plan(GAP_MS, 'gap', true),
    turnEnded: () => plan(TURN_MS, 'turn', false),
    /** The window or the conversation came back to the front. */
    returned() {
      if (now() - returnedAt < RETURN_EVERY_MS) return
      returnedAt = now()
      plan(0, 'return', false)
    },
    /** Rows known or suspected to be missing have not been read yet. */
    pending: () => running || next !== null,
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
}

const id = (value: unknown) => (typeof value === 'string' ? value.replace(/[^\w.:-]/g, '').slice(0, 100) : '') || '?'

/** The desktop log's line for a conversation that was behind: where, why and how many rows, never what they say. */
export function missedRowsLine([host, session, why, rows]: readonly unknown[]): string {
  const reason = MISSED_WHYS.find((known) => known === why) ?? 'unknown'
  const count = typeof rows === 'number' && Number.isFinite(rows) ? Math.max(0, Math.round(rows)) : 0
  return `A conversation was behind its host and was read again: ${count} rows, session ${id(session)} on ${id(host)} (${reason}).`
}
