import type { AgentEvent } from '@ramu/shared/types'
import { type ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { awaitedCommands, turnWorkEnd } from '@ramu/shared/chat/helperPresentation'
import { automaticMessage, goalCarriedOn, reportedStop, resumedTurns } from '@ramu/shared/chat/turnResult'
import { continuedParts, wakeOnlyMessage } from '@ramu/shared/chat/turnContinuations'
import { blockAt } from './blocks'
import { type Turn } from '../types'

/** The agent producing something: after a turn's result this is a new turn, such as a goal continuing on its own. */
const agentOutput = (block: Block) =>
  block.kind === 'tools' || ['thinking', 'text', 'content', 'agent', 'earlier-work'].includes(block.event.kind)

/** A message steered into a running turn: it continues that turn rather than starting a new one. */
export const steerBlock = (block: Block) =>
  block.kind === 'event' && block.event.kind === 'user' && !!block.event.steered

/** The agent's calls, here or left on the host until opened. */
const madeCalls = (block: Block) =>
  block.kind === 'tools' || (block.event.kind === 'earlier-work' && block.event.steps > 0)

/** An update sent with the message before it, so it belongs wherever that message does. */
const joinedBlock = (block: Block) => block.kind === 'event' && block.event.kind === 'user' && !!block.event.joined

/**
 * A message steered in while the agent was already writing its answer: no call followed it, so the answer was written
 * without it and the provider ran it as the next turn. Taken out of the turn it arrived in, with any updates sent in
 * the same request.
 */
function takeLateSteer(turn: Turn, carried: Set<AgentEvent>): Block[] {
  const at = turn.items.findLastIndex((block) => steerBlock(block) && !joinedBlock(block))
  if (at < 0) return []
  // A goal carrying on by itself after the result is its own work, not the turn of a message steered in before it.
  if (at < turn.items.findLastIndex((block) => block.kind === 'event' && carried.has(block.event))) return []
  if (
    turn.items
      .slice(at + 1)
      .some((block) => madeCalls(block) || (block.kind === 'event' && block.event.kind === 'agent'))
  )
    return []
  let end = at + 1
  while (end < turn.items.length && joinedBlock(turn.items[end]!)) end++
  return turn.items.splice(at, end - at)
}

/**
 * One user message and everything the agent did in answer to it. Messages steered in while it ran stay inside it, so
 * the turn keeps one start, one timer and one summary line. One that arrived too late for the turn heads the work the
 * agent then did for it, so it never reads as ignored by the answer above it. Work the agent picks up by itself after
 * the result (a goal carrying on, the commands it waited on ending, a helper reporting back, a message from Ramu or
 * another thread soon after) stays in the turn too, as a "Continued for" part, so its clock never starts over.
 */
export function toTurns(blocks: Block[], events: AgentEvent[]): Turn[] {
  const turns: Turn[] = []
  const carried = goalCarriedOn(events)
  const carriedOn = resumedTurns(events)
  // The result each turn last ended on, which decides whether work after it carries the turn on.
  const lastResult = new Map<Turn, AgentEvent>()
  blocks.forEach((block, index) => {
    const current = turns.at(-1)
    const result = current && lastResult.get(current)
    if (
      current?.ended &&
      result &&
      carriedOn.has(result) &&
      (agentOutput(block) || (block.kind === 'event' && automaticMessage(block.event)))
    ) {
      current.ended = false
      delete current.interrupted
      delete current.failed
      delete current.endedAt
      lastResult.delete(current)
      ;(current.resumes ??= []).push(block)
      current.items.push(block)
      return
    }
    if (block.kind === 'event' && block.event.kind === 'user' && !(block.event.steered && turns.length)) {
      turns.push({ key: index, user: block, items: [], ended: false, startedAt: block.event.at })
      return
    }
    let turn = turns.at(-1)
    if (!turn || (turn.ended && agentOutput(block))) {
      const [late = null, ...joined] = turn ? takeLateSteer(turn, carried) : []
      const at = late ? blockAt(late) : blockAt(block)
      turn = {
        key: turn ? index : -1,
        user: late,
        items: joined,
        ended: false,
        ...(at !== undefined ? { startedAt: at } : {}),
      }
      turns.push(turn)
    }
    turn.items.push(block)
    if (block.kind === 'event' && block.event.kind === 'result') {
      lastResult.set(turn, block.event)
      turn.ended = true
      const stop = reportedStop(block.event)
      turn.interrupted = stop
      turn.failed = block.event.isError && !stop
      turn.endedAt = block.event.at
    }
  })
  // A thread opens on its latest events first. It starts with a message, so a first turn without one of its own, or
  // headed by a message steered into it, began in events still to come.
  const first = turns[0]
  if (first && (!first.user || steerBlock(first.user))) first.cut = true
  // Terminal states also end turns without a provider result (interrupts and failures).
  const ends = new Map<AgentEvent | null, { at?: number; state: 'idle' | 'failed' | 'stopped' }>()
  let user: AgentEvent | null = null
  const starts = new Set(turns.map((turn) => (turn.user?.kind === 'event' ? turn.user.event : null)))
  for (const event of events) {
    if (event.agentId) continue
    if (event.kind === 'user' && (!event.steered || starts.has(event))) user = event
    if (
      event.kind === 'state' &&
      (event.state === 'idle' || event.state === 'failed' || event.state === 'stopped') &&
      (!ends.has(user) || (ends.get(user)!.state === 'idle' && event.state !== 'idle'))
    )
      ends.set(user, { at: event.at, state: event.state })
  }
  // Background commands have no block of their own, so the ones the agent waited on are read from the events.
  const awaited = awaitedCommands(events)
  turns.forEach((turn, index) => {
    const key = turn.user?.kind === 'event' ? turn.user.event : null
    const end = ends.get(key)
    // A turn carried on after its first result ends with its last result, not the stop after the first.
    if (!turn.resumes || turn.ended) turn.endedAt ??= end?.at
    if (!turn.ended) {
      if (end?.state === 'failed') turn.failed = true
      else if (end?.state === 'stopped') turn.interrupted = true
      else if (turn.items.some((block) => block.kind === 'event' && block.event.kind === 'error')) turn.failed = true
    }
    if (!turn.ended && !end && !turn.failed) turn.unreported = true
    const next = turns[index + 1]?.user
    if (next?.kind === 'event' && !automaticMessage(next.event)) turn.nextMessage = true
    // A message steered into a running turn starts the next turn before the agent reports a result; with no stop or
    // failure in between, the agent carried on rather than stopped.
    if (!turn.ended && index < turns.length - 1 && !end && !turn.failed) turn.ended = true
    if (turn.endedAt !== undefined && !turn.interrupted && !turn.failed)
      turn.endedAt = turnWorkEnd(
        turn.endedAt,
        [
          ...turn.items.flatMap((block) =>
            block.kind === 'event' && block.event.kind === 'agent' ? [block.event] : [],
          ),
          ...awaited,
        ],
        turns[index + 1]?.startedAt,
      )
  })
  return turns
}

/** One part of a turn: the work before the first steer, or a steer (or a report that carried the turn on) and what followed. */
export interface TurnPart {
  /** The message that starts the part: a steer, or a message from Ramu or another thread with something to read. */
  steer: Block | null
  items: Block[]
  /** Where in `items` the agent last carried the part on by itself (see `continuedParts`). */
  continuedFrom?: number
}

/**
 * A turn's items split at each steered message and at each report that carried the turn on. A wake that only says the
 * agent's background commands or helpers finished stays in the part it continues (see `continuedParts`).
 */
export function turnParts(items: Block[], resumes: readonly Block[] = []): TurnPart[] {
  return continuedParts(items, {
    steer: steerBlock,
    resume: (block) => resumes.includes(block),
    heads: (block) => block.kind === 'event' && block.event.kind === 'user' && !wakeOnlyMessage(block.event),
  }).map(({ head, ...part }) => ({ steer: head, ...part }))
}
