import type { AgentEvent } from '../types'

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

/**
 * The results after which a goal carried on by itself: the goal's last save between the result and the next work is
 * active with its turn counted, as `turnStartedAt` reads it. That work is the goal's own next turn, never the turn of a
 * message steered in before the result, which keeps its place (and its "Continued for") in the turn it arrived in.
 */
export function goalCarriedOn(events: readonly AgentEvent[]): Set<AgentEvent> {
  const carried = new Set<AgentEvent>()
  let result: AgentEvent | null = null
  let continued = false
  for (const event of events) {
    if (event.agentId) continue
    if (event.kind === 'result') {
      result = event
      continued = false
    } else if (!result) continue
    else if (event.kind === 'goal') continued = event.goal?.status === 'active' && event.goal.turns > 0
    else if (event.kind === 'user' && !event.steered) result = null
    else if (TURN_OUTPUT_KINDS.includes(event.kind) || event.kind === 'earlier-work') {
      if (continued) carried.add(result)
      result = null
    }
  }
  return carried
}
