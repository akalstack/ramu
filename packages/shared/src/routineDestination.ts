import { chatTargetTitle } from '@ramu/shared/chat/chatTargets'
import { isConversation, isUnwrittenChat } from '@ramu/shared/chat/conversations'
import {
  CHANNEL_APP_NAMES,
  NO_PROJECT,
  type Routine,
  type RoutineDestination,
  type RoutineInput,
  type Task,
} from '@ramu/shared/types'

// Where a routine runs: a chat or thread it sends into, or a new thread each time. Desktop and phone choose and name
// it the same way.

type Choosable = Pick<Task, 'projectId' | 'channel' | 'status' | 'doneAt' | 'lastActiveAt' | 'providers'>

/** A thread no agent has worked in cannot take a message yet. */
const canTake = (task: Choosable) =>
  task.status !== 'archived' && !isUnwrittenChat(task) && task.providers?.length !== 0

/** The chats and threads a routine can send into: archived ones left out, the latest first and done ones last. */
export function destinationChoices<T extends Choosable>(tasks: readonly T[]): { chats: T[]; threads: T[] } {
  const open = tasks
    .filter(canTake)
    .sort((a, b) => Number(!!a.doneAt) - Number(!!b.doneAt) || b.lastActiveAt - a.lastActiveAt)
  return { chats: open.filter(isConversation), threads: open.filter((task) => !isConversation(task)) }
}

/**
 * The routine's destination, from the thread as this device lists it now, else as the host described it: a list holds
 * neither deleted threads nor long-finished ones. Null for a routine that starts its own threads.
 */
export function routineDestination(
  routine: Pick<Routine, 'targetTaskId' | 'destination'>,
  task: (Pick<Task, 'title' | 'status' | 'doneAt'> & Pick<Task, 'projectId' | 'channel'>) | undefined,
): RoutineDestination | null {
  if (!routine.targetTaskId) return null
  if (task)
    return {
      kind: isConversation(task) ? 'chat' : 'thread',
      title: task.title,
      state: task.status === 'archived' ? 'archived' : task.doneAt ? 'done' : 'open',
      ...(routine.destination?.app ? { app: routine.destination.app } : {}),
    }
  return routine.destination ?? { kind: 'thread', title: null, state: 'open' }
}

/** Whether a routine can no longer reach its destination, and so has to be given another one. */
export const destinationLost = (destination: RoutineDestination | null) =>
  destination?.state === 'archived' || destination?.state === 'deleted'

/** What the person should know about a destination, or null; English copy, looked up with `t()`. */
export function destinationNote(destination: RoutineDestination | null): string | null {
  if (!destination) return null
  const chat = destination.kind === 'chat'
  switch (destination.state) {
    case 'open':
      return null
    case 'done':
      return 'This thread is done. The next run reopens it.'
    case 'archived':
      return chat
        ? 'This project is archived, so the routine stops at its next run. Unarchive it or choose another place.'
        : 'This thread is archived, so the routine stops at its next run. Unarchive it or choose another place.'
    case 'deleted':
      return 'The project or thread it ran in was deleted. Edit the routine to choose where it runs.'
  }
}

/** The short form for a list row, or null while nothing is wrong. */
export function destinationFlag(destination: RoutineDestination | null): string | null {
  if (!destinationLost(destination)) return null
  if (destination!.state === 'deleted') return 'Project or thread deleted'
  return destination!.kind === 'chat' ? 'Project archived' : 'Thread archived'
}

type Say = (text: string, values?: Record<string, string>) => string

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

/** Where a routine with no destination does its work, in one line. `say` translates. */
export function ownThreadText(
  routine: Pick<Routine, 'prompt' | 'message' | 'deliver' | 'projectId' | 'answers'>,
  project: string | null,
  say: Say,
): string {
  const answers = answersTitle(routine)
  if (answers && routine.prompt.trim())
    return routine.projectId === NO_PROJECT
      ? say('Own thread, result sent to {0}', { 0: answers })
      : say('Own thread in {0}, result sent to {1}', { 0: project ?? '', 1: answers })
  if (routine.deliver) return say('No thread: it posts to {0}.', { 0: chatTargetTitle(routine.deliver) })
  if (!routine.prompt.trim() && routine.message?.trim()) return say('No thread: the message comes to you.')
  return routine.projectId === NO_PROJECT
    ? say('Its own thread, with no repository: the agent works in an empty folder, not in your code.')
    : say('Its own thread in {0}', { 0: project ?? '' })
}

/**
 * The routine set to send into `task`. The thread's own project, checkout and agent apply, so the choices a thread of
 * the routine's own would take are dropped.
 */
export function withDestination(
  input: RoutineInput,
  task: { id: string; projectId: string; workspaceId: string | null },
): RoutineInput {
  const {
    deliver: _deliver,
    readOnly: _readOnly,
    thread: _thread,
    destination: _was,
    answerTaskId: _answerTaskId,
    answers: _answers,
    ...rest
  } = input as Routine
  return { ...rest, targetTaskId: task.id, projectId: task.projectId, workspaceId: task.workspaceId }
}
