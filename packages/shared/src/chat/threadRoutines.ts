import type { RamuMethods } from '../api'
import type { Language } from '../i18n'
import { deviceClock } from './deviceClock'
import type { Say } from '../timingWords'

/** A routine or wait that sends into a thread, or only sends its answer there. */
export interface ThreadRoutine {
  id: string
  name: string
  taskId: string
  /** When it next runs; null for one an event starts, a wait, and one that is paused. */
  nextRunAt: number | null
  /** A one-time wait, which ends rather than pauses. */
  wait?: true
  /** It runs in threads of its own and sends its results to this chat app conversation. */
  answers?: true
  /** It also sends the person a message each time, which stops with it. */
  messages?: true
  /** Archiving the thread paused it, and nobody changed that since. */
  pausedByArchive?: true
}
/** What depends on some threads, as their host knows it. */
export interface ThreadRoutines {
  routines: ThreadRoutine[]
  /** Active reminders set in them, which are only a message to the person and arrive all the same. */
  reminders: number
}

/** The host's calls, for one host. */
export type HostCall = <M extends 'routines.ofThreads' | 'routines.pause' | ArchiveMethod>(
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<Awaited<ReturnType<RamuMethods[M]>>>
type ArchiveMethod = 'tasks.archive' | 'tasks.archivePausing' | 'tasks.undoArchive'
export interface RoutineQuestion {
  title: string
  lines: string[]
  confirm: string
  cancel: string
}
/** Shows a question and resolves with whether the person agreed. */
export type AskRoutines = (question: RoutineQuestion) => Promise<boolean>

const NONE: ThreadRoutines = { routines: [], reminders: 0 }
/** How many names a question shows before it counts the rest. */
const NAMED = 3

/** What depends on threads of one host. A host too old to say depends on nothing, so it is never asked about. */
export async function readThreadRoutines(call: HostCall, taskIds: string[]): Promise<ThreadRoutines> {
  try {
    return await call('routines.ofThreads', taskIds)
  } catch (error) {
    if (/Unknown method/.test(error instanceof Error ? error.message : String(error))) return NONE
    throw error
  }
}

function names(routines: ThreadRoutine[], say: Say): string {
  const shown = routines.slice(0, NAMED).map((routine) => routine.name)
  const rest = routines.length - shown.length
  return rest ? say('{0} and {1} more', { 0: shown.join(', '), 1: rest }) : shown.join(', ')
}

/** What becomes of the routines, waits and reminders of threads that are archived or deleted, one line each. */
function impactLines({ routines, reminders }: ThreadRoutines, change: 'archive' | 'delete', say: Say): string[] {
  const active = routines.filter((routine) => !routine.pausedByArchive)
  const answers = active.filter((routine) => routine.answers)
  const into = active.filter((routine) => !routine.answers)
  const pausing = into.filter((routine) => !routine.wait)
  const waits = into.filter((routine) => routine.wait)
  const messages = pausing.filter((routine) => routine.messages)
  return [
    ...(pausing.length ? [say('Routines that pause: {0}.', { 0: names(pausing, say) })] : []),
    ...(messages.length ? [say('Their messages to you stop too: {0}.', { 0: names(messages, say) })] : []),
    ...(waits.length ? [say('Waits that end: {0}.', { 0: names(waits, say) })] : []),
    ...(answers.length
      ? [
          change === 'archive'
            ? say('Still running, with results sent to the chat app: {0}.', { 0: names(answers, say) })
            : say('Still running, but their results no longer reach the chat app: {0}.', { 0: names(answers, say) }),
        ]
      : []),
    ...(reminders
      ? [
          reminders === 1
            ? say('1 reminder will still arrive.')
            : say('{0} reminders will still arrive.', { 0: reminders }),
        ]
      : []),
  ]
}

/** What a delete confirmation adds: nothing when no routine or wait depends on the threads. */
export function deleteRoutineLines(found: ThreadRoutines, say: Say): string[] {
  if (!found.routines.some((routine) => !routine.pausedByArchive)) return []
  const lines = impactLines(found, 'delete', say)
  return found.routines.some((routine) => !routine.pausedByArchive && !routine.wait && !routine.answers)
    ? [...lines, say('Edit a paused routine to choose another place.')]
    : lines
}

/** The question before archiving; null when nothing that sends into the threads would stop. */
export function archiveQuestion(found: ThreadRoutines, say: Say): RoutineQuestion | null {
  const stopping = found.routines.filter((routine) => !routine.pausedByArchive && !routine.answers)
  if (!stopping.length) return null
  const pauses = stopping.some((routine) => !routine.wait)
  return {
    title: pauses ? say('Archive and pause routines?') : say('Archive and end waits?'),
    lines: [
      ...impactLines(found, 'archive', say),
      ...(pauses ? [say('Unarchiving offers to resume the paused ones.')] : []),
    ],
    confirm: pauses ? say('Archive and pause') : say('Archive and end'),
    cancel: say('Cancel'),
  }
}

export interface ArchivingThread {
  call: HostCall
  taskId: string
}
/** Archives and brings back threads the person was asked about, each as they agreed to it. */
export interface Archiving {
  /** Whether the person agreed to pause routines or end waits. */
  pauses: boolean
  archive(thread: ArchivingThread): Promise<unknown>
  undo(thread: ArchivingThread): Promise<unknown>
}

/** Everything that depends on threads that may be on several hosts, read with one call for each. */
export async function readAllThreadRoutines(
  threads: readonly ArchivingThread[],
): Promise<ThreadRoutines & { pausing: Set<string> }> {
  const hosts = new Map<HostCall, string[]>()
  for (const { call, taskId } of threads) hosts.set(call, [...(hosts.get(call) ?? []), taskId])
  const found = await Promise.all([...hosts].map(([call, taskIds]) => readThreadRoutines(call, taskIds)))
  const routines = found.flatMap((one) => one.routines)
  return {
    routines,
    reminders: found.reduce((sum, one) => sum + one.reminders, 0),
    pausing: new Set(
      routines.flatMap((routine) => (routine.answers || routine.pausedByArchive ? [] : [routine.taskId])),
    ),
  }
}

/**
 * Asks once about all the routines and waits that archiving these threads stops, and only when there are any. Null when
 * the person keeps the threads.
 */
export async function askToArchive(
  threads: readonly ArchivingThread[],
  ask: AskRoutines,
  say: Say,
): Promise<Archiving | null> {
  const found = await readAllThreadRoutines(threads)
  const question = archiveQuestion(found, say)
  if (question && !(await ask(question))) return null
  return {
    pauses: !!question,
    // Only a thread the question was about pauses anything: a routine set since is not the person's answer.
    archive: ({ call, taskId }) =>
      found.pausing.has(taskId) ? call('tasks.archivePausing', taskId) : call('tasks.archive', taskId, true),
    undo: ({ call, taskId }) =>
      found.pausing.has(taskId) ? call('tasks.undoArchive', taskId) : call('tasks.archive', taskId, false),
  }
}

/**
 * After threads were unarchived, offers to resume what archiving them paused. Resuming starts from the next time on, so
 * the missed ones never run. It fails quietly: the threads are back, and the routines can be resumed from their page.
 */
export async function offerResume(threads: readonly ArchivingThread[], ask: AskRoutines, say: Say): Promise<void> {
  const paused = (
    await Promise.all(
      threads.map(async ({ call, taskId }) => {
        const { routines } = await readThreadRoutines(call, [taskId]).catch(() => NONE)
        return routines.filter((routine) => routine.pausedByArchive).map((routine) => ({ call, routine }))
      }),
    )
  ).flat()
  if (!paused.length) return
  const agreed = await ask({
    title: say('Resume routines?'),
    lines: [
      say('Archiving paused: {0}.', {
        0: names(
          paused.map(({ routine }) => routine),
          say,
        ),
      }),
      say('They run from their next time on; the times they missed do not run.'),
    ],
    confirm: say('Resume'),
    cancel: say('Keep paused'),
  })
  if (agreed) await Promise.all(paused.map(({ call, routine }) => call('routines.pause', routine.id, false)))
}

/** What the Undo notice adds after marking threads done, when a routine opens one again; empty when none does. */
export async function reopensLine(threads: readonly ArchivingThread[], say: Say, language: Language): Promise<string> {
  const { routines } = await readAllThreadRoutines(threads).catch(() => NONE)
  const next = routines
    .filter((routine) => !routine.answers && !routine.pausedByArchive)
    .sort((a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity))[0]
  if (!next) return ''
  if (next.nextRunAt === null) return say('Reopens when “{0}” runs', { 0: next.name })
  // A weekday names the day only within the coming week.
  const near = next.nextRunAt - Date.now() < 6 * 24 * 60 * 60_000
  const clock = deviceClock(language)
  const day = new Intl.DateTimeFormat(
    clock.locale,
    near ? { weekday: 'long' } : { day: 'numeric', month: 'short' },
  ).format(next.nextRunAt)
  return say('Reopens {0} for “{1}”', { 0: `${day} ${clock.time(next.nextRunAt)}`, 1: next.name })
}
