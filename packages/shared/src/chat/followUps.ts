import type { ChatFollowUp, FiredFollowUp } from '../types/workspace'

/** The longest label shown for a follow-up; a longer one, or a note standing in for one, is cut at a word. */
export const FOLLOW_UP_LABEL_MAX = 80

/**
 * What the person reads for a follow-up: the label its agent gave it, or, for one without, the first sentence of the
 * note the agent wrote for itself, cut to a line.
 */
export function followUpLabel(followUp: Pick<ChatFollowUp, 'label' | 'note'>): string {
  const label = followUp.label?.trim()
  if (label) return clip(label)
  const text = followUp.note.trim().replace(/\s+/g, ' ')
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(text)?.[1] ?? text
  return clip(sentence.replace(/[.]$/, ''))
}

function clip(text: string): string {
  if (text.length <= FOLLOW_UP_LABEL_MAX) return text
  const cut = text.slice(0, FOLLOW_UP_LABEL_MAX - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > FOLLOW_UP_LABEL_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

export interface FollowUpStep {
  id: string
  label: string
  /** It fired: its note reached the agent. */
  done: boolean
  /** The agent's full note, for a step still waiting. */
  note?: string
}

/** The follow-ups that wait on one set of threads, as one list of steps in the order the agent left them. */
export interface FollowUpChecklist {
  /** Stable for the set of threads, for a list key. */
  key: string
  threadIds: string[]
  /** The threads that have not sent their final report yet; empty once every step fired. */
  waitingFor: string[]
  steps: FollowUpStep[]
}

const keyOf = (threadIds: readonly string[]) => [...threadIds].sort().join(',')

/**
 * The checklists under a chat: follow-ups waiting on the same threads are one list, steps in the order they were left,
 * with the ones that fired ticked. Lists come in the order of their first step.
 */
export function followUpChecklists(
  waiting: readonly ChatFollowUp[],
  fired: readonly FiredFollowUp[] = [],
): FollowUpChecklist[] {
  type Timed = FollowUpStep & { at: number }
  const lists = new Map<string, Omit<FollowUpChecklist, 'steps'> & { first: number; steps: Timed[] }>()
  const listOf = (threadIds: string[], at: number) => {
    const key = keyOf(threadIds)
    const found = lists.get(key)
    if (found) {
      found.first = Math.min(found.first, at)
      return found
    }
    const made = { key, threadIds, waitingFor: [] as string[], steps: [] as Timed[], first: at }
    lists.set(key, made)
    return made
  }
  for (const followUp of fired)
    listOf(followUp.threadIds, followUp.createdAt).steps.push({
      id: followUp.id,
      label: followUp.label,
      done: true,
      at: followUp.createdAt,
    })
  for (const followUp of waiting) {
    const list = listOf(followUp.threadIds, followUp.createdAt)
    list.waitingFor = followUp.threadIds.filter((id) => !followUp.reported.includes(id))
    list.steps.push({
      id: followUp.id,
      label: followUpLabel(followUp),
      done: false,
      note: followUp.note,
      at: followUp.createdAt,
    })
  }
  return [...lists.values()]
    .sort((a, b) => a.first - b.first)
    .map(({ first: _first, steps, ...list }) => ({
      ...list,
      steps: steps.sort((a, b) => a.at - b.at).map(({ at: _at, ...step }) => step),
    }))
}
