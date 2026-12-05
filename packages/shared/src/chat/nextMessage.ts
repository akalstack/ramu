import type { AgentEvent, AgentSessionState } from '../types'
import { requestOutcomes } from './questions'
import { resultStopped } from './turnResult'
import { latestTasks } from './agentTasks'
import { helperActive } from './helperPresentation'

/**
 * How many next messages a turn offers: one, drawn in the empty message box, where Enter (or Send on the phone) sends
 * it as it is. The reply stays a list so a phone or desktop on an older build still reads it.
 */
export const NEXT_MESSAGE_MAX = 1
const MAX_LENGTH = 160

/** The only events `nextMessagePoint` reads. */
export const NEXT_MESSAGE_KINDS: readonly AgentEvent['kind'][] = [
  'queue',
  'question',
  'permission-request',
  'request-resolved',
  'user',
  'result',
  'error',
]

/**
 * Whether the thread is at a point where predicting the person's next message helps: the last turn finished cleanly and
 * nothing is waiting on them or already queued. `at` is the turn's position, so one prediction serves every device.
 */
export function nextMessagePoint(events: readonly AgentEvent[], state: AgentSessionState): { at: number } | null {
  if (state !== 'idle') return null
  const outcomes = requestOutcomes(events as AgentEvent[])
  let at = -1
  let queued = 0
  for (let index = 0; index < events.length; index++) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'queue') queued = event.messages.length
    // A question still open is what the person answers next; suggesting something else would talk past it.
    if (event.kind === 'question' && !outcomes.has(event.requestId)) return null
    if (event.kind === 'user') at = -1
    if (event.kind === 'result') at = resultStopped(event) ? -1 : index
    if (event.kind === 'error') at = -1
  }
  return at < 0 || queued > 0 ? null : { at }
}

/** What Ramu knows about the thread beyond the conversation, so a suggestion can name the real next step. */
export interface NextMessageFacts {
  goal?: string
  uncommittedFiles?: number
  /** Background commands and helpers still running, which the agent picks up again by itself when they end. */
  stillRunning?: string[]
}

/** The thread's background commands and helpers still running, named as the agent named them, a few at most. */
export function stillRunning(events: AgentEvent[]): string[] {
  return latestTasks(events)
    .filter(helperActive)
    .map((task) => task.name.replace(/\s+/g, ' ').trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 6)
}

export function nextMessagePrompt(facts: NextMessageFacts, transcript?: string): string {
  const known = [
    facts.goal ? `The thread's goal: ${facts.goal}` : '',
    facts.uncommittedFiles ? `Uncommitted changes: ${facts.uncommittedFiles} file(s).` : '',
  ].filter(Boolean)
  const running = facts.stillRunning?.length
    ? [
        `Still running in the background, and the agent carries on by itself as each ends:\n${facts.stillRunning.map((name) => `- ${name}`).join('\n')}`,
        'So do not suggest the steps the agent said it will take once they finish, or asking it to check on them or continue: it does that without being asked. Suggest only what the person might add meanwhile, such as a change of plan, a correction or another task, and give none if nothing fits.',
      ].join('\n')
    : ''
  const goal = facts.goal
    ? 'The agent keeps working toward the goal on its own; do not suggest the next step toward it that it is already taking.'
    : ''
  return [
    `Predict what the person will most likely send next in this conversation, as they would type it: short, direct, in their language and voice, at most ${MAX_LENGTH} characters. Give the single most likely one: the person can send it with one key, so it must be something they would send as it is. Prefer the concrete step the work is ready for, such as running or testing what was built, fixing what failed, committing, or opening a pull request. Do not ask them questions, greet, thank, or repeat what they already said. If you asked them something or no next step is clear, give none.`,
    known.length ? `What is known about the thread:\n${known.join('\n')}` : '',
    running,
    goal,
    transcript ? `The end of the conversation:\n${transcript}` : '',
    'Do not use tools. Reply with only JSON: {"suggestions": ["…"]}',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The suggestions in a model's reply: single lines, deduplicated and bounded; anything unreadable is none. */
export function parseNextMessages(reply: string): string[] {
  const json = /\{[\s\S]*\}/.exec(reply)?.[0]
  if (!json) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return []
  }
  const list = (parsed as { suggestions?: unknown } | null)?.suggestions
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of list) {
    if (typeof item !== 'string') continue
    const text = item.replace(/\s+/g, ' ').trim()
    if (!text || text.length > MAX_LENGTH || seen.has(text.toLowerCase())) continue
    seen.add(text.toLowerCase())
    out.push(text)
    if (out.length === NEXT_MESSAGE_MAX) break
  }
  return out
}
