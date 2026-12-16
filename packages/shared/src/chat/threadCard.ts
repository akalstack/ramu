// What a thread's card in a conversation says, the same on the desktop and the phone: its status, the provider and
// model it runs, and the line a thread's done, archived or late start leaves.
import { providerName } from '../providers/providers'
import type { StatusKind } from '../tokens'
import type { AgentEvent, AgentProvider, AgentSettings, ReasoningEffort, StartedThread, Task } from '../types'
import type { TranslationValues } from '../i18n'
import { helperModelLabel } from './helperPresentation'
import { shownDone } from './threadDone'
import { lifecycleChip, threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'
import type { ReportTone } from './threadReport'
import { statusKind, threadStatus } from './threadStatus'

type Say = (text: string, values?: Record<string, string>) => string

/** The provider that leads a thread now (a handoff moves it on), else the one its card recorded when it started. */
export function leadProvider(
  task: { providers?: AgentProvider[]; provider?: AgentProvider } | undefined,
  started?: AgentProvider,
): AgentProvider | undefined {
  return task?.providers?.at(-1) ?? task?.provider ?? started
}

/**
 * What a started thread's card names it running on. Before its agent starts, what it starts on now (the parked start
 * changes when the person picks another model); after, the provider leading it, with the model the card recorded only
 * while that is still the provider, so a mark and a model of two providers never show together.
 */
export function cardAgent(
  task: { providers?: AgentProvider[]; provider?: AgentProvider; startSettings?: AgentSettings } | undefined,
  started: { provider?: AgentProvider; model?: string; effort?: ReasoningEffort | null },
): { provider?: AgentProvider; model?: string; effort?: ReasoningEffort | null } {
  const start = task?.startSettings
  if (start) return { provider: start.provider, model: start.model, effort: start.effort }
  const provider = leadProvider(task, started.provider)
  return provider === started.provider ? { ...started, provider } : { provider }
}

/** The model and effort beside the provider's mark; the provider's own name where no model is known. */
export function threadModelWords(
  thread: { name: string; model?: string; effort?: ReasoningEffort | null | string; provider?: AgentProvider },
  say: Say,
): string {
  const model = helperModelLabel(
    { name: thread.name, model: thread.model, effort: (thread.effort ?? undefined) as ReasoningEffort | undefined },
    say,
  )
  if (thread.model) return model
  const name = thread.provider ? providerName(thread.provider) : ''
  return [name, model].filter(Boolean).join(' · ')
}

export interface CardState {
  glyph: StatusKind
  /** The state word, an English catalog key; absent when the glyph says enough. */
  label?: string
  values?: TranslationValues
  tone: ReportTone
}

const TONES: Record<StatusKind, ReportTone> = {
  running: 'accent',
  'needs-you': 'warn',
  failed: 'bad',
  done: 'good',
  idle: 'muted',
}

const state = (glyph: StatusKind, label?: string, values?: TranslationValues): CardState => ({
  glyph,
  tone: TONES[glyph],
  ...(label ? { label } : {}),
  ...(values ? { values } : {}),
})

type CardTask = LifecycleTask & Pick<Task, 'step'> & Partial<Pick<Task, 'waitingOn' | 'lifecycle'>>

/**
 * How a started thread stands, read the way its sidebar row is (`threadStatus`), so one waiting on another reads as
 * waiting here too, and one at rest never reads as working. Without the thread itself (just started, or on another
 * host) it reads as starting.
 */
export function startedState(
  thread: Pick<StartedThread, 'error' | 'pending'>,
  task: CardTask | undefined,
  goal?: LifecycleGoal | null,
): CardState {
  if (thread.error) return state('failed', 'Failed')
  if (!task) return state(thread.pending ? 'idle' : 'running')
  if (task.status === 'archived') return state('idle', 'Archived')
  const status = threadStatus(task, false, goal)
  if (status) return state(statusKind(status), status.short, status.values)
  const lifecycle = threadLifecycle(task, goal, task.lifecycle)
  if (lifecycle.state === 'delivered' || lifecycle.state === 'verified' || lifecycle.outcome === 'finished') {
    const chip = lifecycleChip(lifecycle)
    return state('done', chip.label, chip.values)
  }
  return shownDone(task) ? state('done', 'Done') : state('idle')
}

export type ThreadNoteEvent = Extract<
  AgentEvent,
  { kind: 'thread-archived' } | { kind: 'thread-done' } | { kind: 'thread-room-started' }
>

/**
 * The line a thread leaves when an agent marked it done, Ramu archived it, or when it started after waiting for room, and
 * whether it can still be undone. `task` is the thread as it is now: restored or reopened since reads as undone.
 */
export function threadNote(
  event: ThreadNoteEvent,
  task: Pick<Task, 'status' | 'doneAt'> | undefined,
  undone = false,
): { text: string; values: Record<string, string>; undoable: boolean } {
  const values = { '0': event.title }
  if (event.kind === 'thread-room-started') return { text: '“{0}” started.', values, undoable: false }
  const done = event.kind === 'thread-done'
  const applied = !undone && (task === undefined || (done ? !!task.doneAt : task.status === 'archived'))
  if (!applied && (undone || !(done && event.afterTurn))) return { text: 'Kept “{0}” open.', values, undoable: false }
  const text = !applied
    ? 'Marks “{0}” done when this turn ends.'
    : done
      ? event.reason === 'delivered'
        ? 'Delivered, so “{0}” moved to Done.'
        : 'Marked “{0}” done.'
      : 'Archived “{0}”.'
  return { text, values, undoable: true }
}
