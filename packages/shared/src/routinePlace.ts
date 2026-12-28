import { CHANNEL_APP_NAMES } from '@ramu/shared/types/channels'
import type { Routine } from '@ramu/shared/types'

// How a routine's place is named: where it runs, and the chat app conversation its results go to.

export type Say = (text: string, values?: Record<string, string>) => string

/** The title of the chat app conversation a routine's results go to; null when it has none or its app was unlinked. */
export const answersTitle = (routine: Pick<Routine, 'answers'>): string | null =>
  routine.answers?.app ? (routine.answers.title ?? CHANNEL_APP_NAMES[routine.answers.app]) : null

/** The conversation a routine's results can go to while it is edited: the one they go to now. */
export function askedConversation(
  routine: Pick<Routine, 'answerTaskId' | 'answers'>,
): { taskId: string; title: string } | null {
  const title = answersTitle(routine)
  return routine.answerTaskId && title ? { taskId: routine.answerTaskId, title } : null
}

/** Where a routine runs or answers, for the card of a saved one; null for one that keeps its results in Ramu. */
export function placeText(routine: Pick<Routine, 'destination' | 'answers' | 'prompt'>, say: Say): string | null {
  const { destination } = routine
  const answers = answersTitle(routine)
  if (answers) return say(routine.prompt.trim() ? 'Own thread, result sent to {0}' : 'Sent to {0}', { 0: answers })
  if (!destination?.title) return null
  if (destination.app) return say('Runs in {0}', { 0: destination.title })
  return say(destination.kind === 'chat' ? 'Runs in project {0}' : 'Runs in thread {0}', { 0: destination.title })
}

/** The same, short enough for a list row. */
export function rowPlaceText(routine: Pick<Routine, 'destination' | 'answers'>, say: Say): string | null {
  const { destination } = routine
  const answers = answersTitle(routine)
  if (answers) return say('Sent to {0}', { 0: answers })
  if (!destination?.title) return null
  if (destination.app) return say('In {0}', { 0: destination.title })
  return say(destination.kind === 'chat' ? 'In project {0}' : 'In thread {0}', { 0: destination.title })
}
