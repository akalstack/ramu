import type { AgentEvent } from '../types'
import { isResumePrompt } from '@ramu/shared/chat/visibleMessage'

type Result = Extract<AgentEvent, { kind: 'result' }>

// Most providers put a status word in a result's text, but Claude puts its whole final answer there, so only an exact
// status counts; an answer that mentions "abort" or "interrupt" is not a stopped turn.
const STOPPED_STATUS = /^(?:interrupted|aborted|cancell?ed|\[request interrupted by user[^\]]*\])$/i

/** Whether the provider reported the turn as stopped before it finished. */
export const reportedStop = (result: Result): boolean => STOPPED_STATUS.test(result.text.trim())

/** Whether a turn's result says it was cut short: a failure, or a stop the provider reported. */
export const resultStopped = (result: Result): boolean => result.isError || reportedStop(result)

/** The failed result of a turn, which carries the provider's reason: the transcript shows it as an error card. */
export const failedResult = (event: AgentEvent): boolean =>
  // A turn the person stopped is not a failure: its text is only the status word.
  event.kind === 'result' && event.isError && !event.agentId && !!event.text.trim() && !reportedStop(event)

/**
 * Replies that only repeat the reason their turn failed. Some providers (Claude Code, for a refused subscription) send
 * the reason as the agent's reply and again as the failed result; the error card says it once.
 */
export function failureEchoes(events: readonly AgentEvent[]): Set<AgentEvent> {
  const echoes = new Set<AgentEvent>()
  let reply: AgentEvent | null = null
  for (const event of events) {
    if (event.agentId) continue
    if (event.kind === 'text') reply = event
    else if (event.kind === 'user') reply = null
    else if (event.kind === 'result' && failedResult(event)) {
      if (reply?.kind === 'text' && reply.text.trim() === event.text.trim()) echoes.add(reply)
      reply = null
    }
  }
  return echoes
}

/** What the agent shows as work, so a result followed by it means the agent picked the work up again by itself. */
export const TURN_OUTPUT_KINDS: readonly AgentEvent['kind'][] = ['thinking', 'text', 'content', 'tool-use']

/** Whether a goal save says the goal is held: paused, blocked or out of turns, so nothing works it until resumed. */
const heldGoal = (event: Extract<AgentEvent, { kind: 'goal' }>) =>
  !!event.goal && !['active', 'completed'].includes(event.goal.status)

/**
 * Given each of the thread's own events in order, tells which ones end a turn's chance of being carried on by later
 * work because its goal was held, so the wait is not counted:
 * - a result, when a hold that began in its turn still stands. An agent marks its goal blocked with a tool call, so
 *   that save usually comes before the result. A goal left held since before is not this turn's wait.
 * - a hold saved after the result.
 * - a goal made active again after a result that left it held: a resume, however old the hold.
 */
function goalHolds(): (event: AgentEvent) => boolean {
  let held = false
  let began = false
  let heldAtResult = false
  return (event) => {
    if (event.kind === 'goal') {
      const now = heldGoal(event)
      began = now && (began || !held)
      held = now
      return now || (heldAtResult && event.goal?.status === 'active')
    }
    if (event.kind === 'user' && !event.steered && !automaticMessage(event)) began = false
    if (event.kind !== 'result') return false
    const ended = began
    began = false
    heldAtResult = held
    return ended
  }
}

/**
 * The results after which a goal carried on by itself: the goal's last save between the result and the next work is
 * active with its turn counted, as `turnStartedAt` reads it. That work is the goal's own next turn, never the turn of a
 * message steered in before the result, which keeps its place (and its "Continued for") in the turn it arrived in.
 * A goal held at the end of that turn did not carry on, though it is resumed later (`goalHolds`).
 */
export function goalCarriedOn(events: readonly AgentEvent[]): Set<AgentEvent> {
  const carried = new Set<AgentEvent>()
  let result: AgentEvent | null = null
  let continued = false
  const holds = goalHolds()
  for (const event of events) {
    if (event.agentId) continue
    const held = holds(event)
    if (event.kind === 'result') {
      result = held ? null : event
      continued = false
    } else if (!result) continue
    else if (event.kind === 'goal') {
      continued = event.goal?.status === 'active' && event.goal.turns > 0
      if (held) result = null
    } else if (event.kind === 'user' && !event.steered) result = null
    else if (TURN_OUTPUT_KINDS.includes(event.kind) || event.kind === 'earlier-work') {
      if (continued) carried.add(result)
      result = null
    }
  }
  return carried
}

/**
 * A message Ramu or another thread sent by itself (a report, a check result, its commands ending), not one a person
 * wrote: the work it starts can continue the turn before, as work the agent picks up by itself does.
 */
export const automaticMessage = (event: AgentEvent): boolean =>
  event.kind === 'user' && !event.steered && !!event.from && event.from.kind !== 'channel-message'

/** Work picked up by itself this soon after the turn before (and its helpers) stopped continues that turn. */
export const CONTINUE_GAP_MS = 10 * 60_000

/**
 * The results after which the agent picked the work up again by itself and carried on the same turn, so its clock and
 * its summary row keep running and the new work reads as "Continued for": a goal still active, a message from Ramu
 * marked as continuing (the commands it waited on ended), or work resumed within `CONTINUE_GAP_MS` of the turn's last
 * work, counting the sub-agents and background commands that ended after its result (a helper reporting back). A
 * person's own message always starts a new turn, as does one steered in too late for the answer and any work after a
 * turn whose goal was held (`goalHolds`), however soon it comes.
 */
export function resumedTurns(events: readonly AgentEvent[]): Set<AgentEvent> {
  const resumed = new Set<AgentEvent>()
  // When each of the thread's helpers (sub-agents, background commands) ended, to measure the gap from its last work.
  const helperEnds = events.flatMap((event) =>
    event.kind === 'agent' && event.endedAt !== undefined ? [event.endedAt] : [],
  )
  let result: Extract<AgentEvent, { kind: 'result' }> | null = null
  let goalActive = false
  // A message steered in after the turn's last call: its answer was written without it, so the provider runs it as the
  // next turn, which is that message's work, not work picked up by itself.
  let lateSteer = false
  const holds = goalHolds()
  const decide = (at: number | undefined, continues: boolean) => {
    if (!result) return
    const ended = result.at
    if (goalActive || continues) resumed.add(result)
    // Work with no time of its own (older transcripts) cannot tell; the next step that has one decides.
    else if (at === undefined) return
    else if (ended !== undefined) {
      const lastWork = Math.max(ended, ...helperEnds.filter((end) => end >= ended && end <= at))
      if (at - lastWork <= CONTINUE_GAP_MS) resumed.add(result)
    }
    result = null
  }
  for (const event of events) {
    if (event.agentId) continue
    const held = holds(event)
    if (event.kind === 'goal') {
      goalActive = event.goal?.status === 'active'
      // A goal held (paused, blocked, out of turns) and resumed later starts over: the wait was not work.
      if (held) result = null
    } else if (event.kind === 'result') {
      result = resultStopped(event) || lateSteer || held ? null : event
      lateSteer = false
    } else if (event.kind === 'user' && event.steered && !event.joined) lateSteer = true
    else if (event.kind === 'user' && !event.steered) {
      lateSteer = false
      if (automaticMessage(event)) decide(event.at, event.from?.kind === 'ramu' && event.from.continues === true)
      else result = null
    } else {
      if (result && (TURN_OUTPUT_KINDS.includes(event.kind) || event.kind === 'earlier-work')) decide(event.at, false)
      if (event.kind === 'tool-use' || (event.kind === 'earlier-work' && event.steps)) lateSteer = false
    }
  }
  return resumed
}

/** A finished part of a turn as the person reads it: the work that folds or stays beside it, then what stays visible. */
export interface TurnShown<T> {
  /** Work before the answer, and the folding steps after it (tools, thinking): it goes into the summary row. */
  work: T[]
  /** The turn's final answer: the agent's last run of replies. */
  answer: T[]
  /** What arrived after the answer and is meant for the person (a report, a notice, an approval), in order. */
  after: T[]
}

/**
 * Which items of a finished turn are its visible result, the same on the desktop and the phone. The answer is the
 * agent's last reply in the turn, not its last item: a report, a notice, an approval, a tool or a goal update that
 * arrives after it never pulls it into the fold. What follows the answer and does not fold stays visible after it, in
 * order; steps that fold join the work. A turn's parts (split at each message steered in, or where it carried on by
 * itself) end in the answer only in the last part with a reply; parts before it were overtaken, so their replies fold.
 * A part with no reply (a report between turns) is all work, and what does not fold stays open as before.
 */
export function turnShown<T>(
  parts: readonly (readonly T[])[],
  is: { reply: (item: T) => boolean; folds: (item: T) => boolean },
): TurnShown<T>[] {
  const answerPart = parts.findLastIndex((items) => items.some(is.reply))
  return parts.map((items, index) => {
    const last = index < answerPart ? -1 : items.findLastIndex(is.reply)
    if (last < 0) return { work: [...items], answer: [], after: [] }
    let start = last
    while (start > 0 && is.reply(items[start - 1]!)) start--
    const later = items.slice(last + 1)
    return {
      work: [...items.slice(0, start), ...later.filter(is.folds)],
      answer: items.slice(start, last + 1),
      after: later.filter((item) => !is.folds(item)),
    }
  })
}

/** What a turn may record without anything to read, so a retry holding only these and its failure did nothing. */
const UNSEEN: ReadonlySet<AgentEvent['kind']> = new Set(['queue', 'state', 'init', 'provider-wait'])

/**
 * The hidden "continue" messages of Try again whose turn did nothing but fail with the same words as the turn before.
 * Left out of the transcript, the failures stand back to back and read as one with its count, instead of a new
 * identical row for each press.
 */
export function fruitlessRetries(events: readonly AgentEvent[]): Set<AgentEvent> {
  const found = new Set<AgentEvent>()
  let failure: string | null = null
  let retry: AgentEvent | null = null
  for (const event of events) {
    if (event.agentId || UNSEEN.has(event.kind)) continue
    const failed =
      event.kind === 'error' ? event.message : failedResult(event) ? (event as { text: string }).text : null
    if (failed !== null) {
      if (retry && failed === failure) found.add(retry)
      failure = failed
      retry = null
    } else {
      const again = event.kind === 'user' && !event.from && !event.attachments?.length && isResumePrompt(event.text)
      // Anything else that happened stands between the two failures.
      if (!again) failure = null
      retry = again && failure !== null ? event : null
    }
  }
  return found
}
