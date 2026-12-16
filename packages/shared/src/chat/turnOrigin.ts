/** The part of a stored `user` event that says who wrote it and how it reached the agent. */
export interface TurnMessage {
  from?: { kind: string; taskId?: string }
  text?: string
  /** It went into a turn already running (Send now) rather than starting one. */
  steered?: boolean
  /** An update that rode along with another message and started nothing. */
  joined?: boolean
}

/** Who started a turn: the thread it reports to, the person writing in the thread, or Ramu and other threads. */
export type TurnOrigin = 'parent' | 'person' | 'system'

export interface ReportTurn {
  /** The origin of the turn the report is about. Null when no turn says (stored threads, a brief nobody recorded). */
  origin: TurnOrigin | null
  /** The person steered the parent's turn, or wrote in the thread since the parent's previous turn. */
  personChanged: boolean
}

const GOAL_START = 'Work toward this Ramu goal'

function originOf(message: TurnMessage, parentTaskId: string): TurnOrigin {
  const from = message.from
  if (!from) return message.text?.startsWith(GOAL_START) ? 'system' : 'person'
  return from.kind === 'thread-message' && from.taskId === parentTaskId ? 'parent' : 'system'
}

/**
 * Who the turn a thread's report is about came from. The turn belongs to whoever started it: a message steered into
 * it changes nothing about that, so the person steering the parent's turn leaves it the parent's, and a message sent
 * when the thread is idle or queued behind the turn is a turn of its own. A goal continuation, a note from Ramu or a
 * message from another thread starts nothing of its own: the turn before decides. Messages in stored order.
 */
export function reportTurn(messages: readonly TurnMessage[], parentTaskId: string): ReportTurn {
  const turns: { origin: TurnOrigin; steeredByPerson: boolean }[] = []
  for (const message of messages) {
    if (message.joined) continue
    if (message.steered) {
      const turn = turns.at(-1)
      if (turn && originOf(message, parentTaskId) === 'person') turn.steeredByPerson = true
      continue
    }
    turns.push({ origin: originOf(message, parentTaskId), steeredByPerson: false })
  }
  const last = turns.findLastIndex((turn) => turn.origin !== 'system')
  if (last < 0) return { origin: null, personChanged: false }
  const origin = turns[last]!.origin
  if (origin !== 'parent') return { origin, personChanged: false }
  const before = turns.slice(0, last).findLastIndex((turn) => turn.origin === 'parent')
  const since = turns.slice(before + 1, last)
  return {
    origin,
    personChanged:
      turns[last]!.steeredByPerson || since.some((turn) => turn.origin === 'person' || turn.steeredByPerson),
  }
}
