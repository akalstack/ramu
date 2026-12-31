// What a thread's card in a conversation says, the same on the desktop and the phone: its status, the provider and
// model it runs, and the line a thread's done, archived or late start leaves.
import { PAUSED_REASONS } from '../resources'
import { providerName } from '../providers/providers'
import type { StatusKind } from '../tokens'
import type {
  AgentEvent,
  AgentProvider,
  AgentSettings,
  ReasoningEffort,
  Routine,
  StartedThread,
  Task,
  ThreadHold,
} from '../types'
import type { TranslationValues } from '../i18n'
import type { EventMark } from './eventMarks'
import { helperModelLabel } from './helperPresentation'
import { goalWaitWords } from './goalHold'
import { DONE_REASON_LINES } from '../threadCleanup'
import { shownDone } from './threadDone'
import { lifecycleChip, asksPerson, threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'
import type { ReportTone } from './threadReport'
import { routineAgent } from './threadProviders'
import { routineKind } from '../routineKind'
import { holdWaitText, statusKind, threadStatus } from './threadStatus'

type Say = (text: string, values?: Record<string, string>) => string

/** The provider that leads a thread now (a handoff moves it on), else the one its card recorded when it started. */
export function leadProvider(
  task: { providers?: AgentProvider[]; provider?: AgentProvider } | undefined,
  started?: AgentProvider,
): AgentProvider | undefined {
  return task?.providers?.at(-1) ?? task?.provider ?? started
}

/** What a card reads of its thread to say what it runs on. */
export type CardAgentTask = {
  providers?: AgentProvider[]
  provider?: AgentProvider
  startSettings?: AgentSettings
  /** Its main session with the settings it has now; null before its agent starts, absent from older hosts. */
  mainSession?: { settings: AgentSettings } | null
}

type CardAgent = { provider?: AgentProvider; model?: string; effort?: ReasoningEffort | null }

/**
 * What a started thread's card names it running on. Before its agent starts, what it starts on now (the parked start
 * changes when the person picks another model); after, what its agent runs on now, so it follows a fallback or a change.
 * An older host doesn't say that: there it is the provider leading it, with the model the card recorded only while that
 * is still the provider, so a mark and a model of two providers never show together.
 */
export function cardAgent(task: CardAgentTask | undefined, started: CardAgent): CardAgent {
  const now = task?.startSettings ?? task?.mainSession?.settings
  if (now) return { provider: now.provider, model: now.model, effort: now.effort }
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

/** What a card says it runs on: the provider, for its mark, and the model and effort as the message box names them. */
export interface RunsOn {
  provider?: AgentProvider
  words: string
}

/** A provider, model and effort as a card says them; null when neither a provider nor a model is known. */
export function runsOn(agent: { provider?: AgentProvider; model?: string; effort?: string | null }, say: Say) {
  const words = threadModelWords({ ...agent, name: '' }, say)
  return agent.provider || agent.model ? { ...(agent.provider ? { provider: agent.provider } : {}), words } : null
}

/** What a thread runs on now, for its card. Before it starts, only a model someone chose. */
export function threadRunsOn(task: CardAgentTask | undefined, started: CardAgent, say: Say): RunsOn | null {
  const agent = cardAgent(task, started)
  const begun = !!task && !task.startSettings && task.mainSession !== null
  return agent.model || begun ? runsOn(agent, say) : null
}

/** What a helper runs on, for the line above several of them; null while its provider has not said a model or effort. */
export function helperRunsOn(
  helper: { provider?: AgentProvider; model?: string; effort?: ReasoningEffort | null },
  threadProvider: AgentProvider | undefined,
  say: Say,
): RunsOn | null {
  if (!helper.model && !helper.effort) return null
  const provider = helper.provider ?? threadProvider
  return { ...(provider ? { provider } : {}), words: helperModelLabel({ ...helper, name: '' }, say) }
}

/** "Switched from Opus 5.6 · High", for a card's details once its thread runs on something else than it started on. */
export function switchedFrom(task: CardAgentTask | undefined, started: CardAgent, say: Say): string {
  const now = task?.startSettings ? undefined : task?.mainSession?.settings
  if (!now || !started.model) return ''
  // An effort its card never recorded says nothing about a change.
  const same = started.provider === now.provider && started.model === now.model
  if (same && (!started.effort || started.effort === now.effort)) return ''
  return say('Switched from {0}', { 0: threadModelWords({ ...started, name: '' }, say) })
}

/** What one part of a split request runs on: its thread's now, else the model its agent named for it. */
export const partRunsOn = (
  part: { model: string | null; effort: string | null },
  task: CardAgentTask | undefined,
  say: Say,
): RunsOn | null =>
  threadRunsOn(task, {}, say) ?? (part.model ? runsOn({ model: part.model, effort: part.effort }, say) : null)

/** What a routine's runs start on; null for one that only sends a message or runs in an existing thread. */
export function routineRunsOn(
  routine: Pick<Routine, 'prompt' | 'targetTaskId'> & { settings?: AgentSettings },
  say: Say,
): RunsOn | null {
  return routineKind(routine) === 'agent' && routineAgent(routine) ? runsOn(routine.settings!, say) : null
}

/** What every row of a group runs on, to say once above them; null when they differ, or one of them says nothing. */
export function sharedRunsOn(rows: readonly (RunsOn | null)[]): RunsOn | null {
  const [first] = rows
  return first && rows.length > 1 && rows.every((row) => row?.words === first.words && row.provider === first.provider)
    ? first
    : null
}

/** The whole of it, for the pointer and a screen reader, where the mark alone names the provider. */
export function runsOnText({ provider, words }: RunsOn): string {
  const name = provider ? providerName(provider) : ''
  return name && !words.startsWith(name) ? `${name} · ${words}` : words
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

/** A started thread's plain status, as its card says it. */
export type StartedPhase =
  'starting' | 'working' | 'waiting' | 'needs-you' | 'blocked' | 'finished' | 'failed' | 'stopped' | 'archived'

/** What a started thread's row on a card shows, on the desktop and the phone, already in the reader's words. */
export interface StartedView {
  phase: StartedPhase
  /** Still going or owed an answer, so it must look unlike a finished one. */
  ongoing: boolean
  glyph: StatusKind
  tone: ReportTone
  /** The status word. */
  status: string
  /** Why it stands there, in a few plain words. */
  reason?: string
  /** The whole story behind the reason (what holds the room, for how long), shown when asked. */
  detail?: string
}

type Translate = (key: string, values?: TranslationValues) => string

const PHASES: Record<StartedPhase, { glyph: StatusKind; tone: ReportTone; status: string }> = {
  starting: { glyph: 'running', tone: 'accent', status: 'Starting' },
  working: { glyph: 'running', tone: 'accent', status: 'Working' },
  waiting: { glyph: 'idle', tone: 'muted', status: 'Waiting' },
  'needs-you': { glyph: 'needs-you', tone: 'warn', status: 'Needs you' },
  finished: { glyph: 'done', tone: 'good', status: 'Finished' },
  failed: { glyph: 'failed', tone: 'bad', status: 'Failed' },
  stopped: { glyph: 'idle', tone: 'muted', status: 'Stopped' },
  blocked: { glyph: 'idle', tone: 'warn', status: 'Blocked' },
  archived: { glyph: 'idle', tone: 'muted', status: 'Archived' },
}

const ONGOING = new Set<StartedPhase>(['starting', 'working', 'waiting', 'needs-you'])

const PERSON_REASONS = {
  approval: 'It needs your approval',
  input: 'It has a question for you',
  'goal-paused': 'Its goal is paused',
  'goal-blocked': 'Its goal is blocked',
  'turn-limit': 'Its goal reached the turn limit',
  'queue-paused': 'Its messages are paused',
}

/** A hold on the host as one short line; `holdWaitText` keeps the rest for the detail. */
function holdReason(hold: ThreadHold, say: Translate): string {
  if (hold.kind === 'command') return say('Waiting to run a command')
  if (hold.kind === 'app') return say('Waiting for {0}', { 0: hold.app })
  if (hold.kind !== 'room') return say('Waiting for the screen')
  if (hold.paused) return say(PAUSED_REASONS[hold.paused.why])
  if (hold.why === 'memory') return say('Waiting for memory')
  if (hold.why === 'processor') return say('Waiting for the processor')
  if (hold.why === 'disk') return say('Waiting for disk space')
  return say('Waiting for room')
}

/**
 * How a thread on a card stands, in five plain words (working, waiting, needs you, finished, failed; a starting,
 * stopped or archived one says so), from the same lifecycle the list reads. A host too old to report why something
 * waits still gives a status.
 */
export function startedView(
  thread: Pick<StartedThread, 'error' | 'pending' | 'host'>,
  task: CardTask | undefined,
  goal: LifecycleGoal | null | undefined,
  say: Translate,
  now = Date.now(),
): StartedView {
  const view = (phase: StartedPhase, reason?: string, detail?: string): StartedView => ({
    phase,
    ongoing: ONGOING.has(phase),
    glyph: PHASES[phase].glyph,
    tone: PHASES[phase].tone,
    status: say(PHASES[phase].status),
    ...(reason ? { reason } : {}),
    ...(detail && detail !== reason ? { detail } : {}),
  })
  if (thread.error) return view('failed', thread.error)
  if (!task)
    return thread.pending
      ? view('waiting', say('Waiting for {0}', { 0: thread.host ?? '' }))
      : view(thread.host ? 'working' : 'starting')
  const lifecycle = threadLifecycle(task, goal, task.lifecycle)
  const wait = lifecycle.waiting
  if (lifecycle.state === 'archived') return view('archived')
  if (wait?.on === 'person') {
    if (wait.why === 'goal-blocked')
      return view('blocked', goal?.reason ? say('Blocked: {0}', { 0: goal.reason }) : say(PERSON_REASONS[wait.why]))
    return view(asksPerson(wait) ? 'needs-you' : 'stopped', say(PERSON_REASONS[wait.why]))
  }
  // Its own commands run now, so it works; checks elsewhere are only waited for.
  const own = wait?.on === 'checks' && !!wait.commands
  if (wait && 'goal' in wait && wait.goal) {
    const { label, values } = goalWaitWords(wait.goal)
    return view(own ? 'working' : 'waiting', say(label, values))
  }
  if (wait?.on === 'room') return view('waiting', holdReason(wait.hold, say), holdWaitText(wait.hold, say, now).full)
  if (wait?.on === 'thread')
    return view('waiting', wait.title ? say('Waiting for “{0}”', { 0: wait.title }) : say('Waiting for another thread'))
  if (wait?.on === 'limit') return view('waiting', say('Waiting for usage to reset'))
  if (wait?.on === 'checks')
    return view(
      own ? 'working' : 'waiting',
      say('Waiting for checks'),
      wait.names?.length ? wait.names.join(', ') : undefined,
    )
  // Where delivered work went is said by the card's delivery line, once; only a verified thread keeps its reason.
  if (lifecycle.state === 'delivered') return view('finished')
  if (lifecycle.state === 'verified') {
    const chip = lifecycleChip(lifecycle)
    return view('finished', say(chip.label, chip.values))
  }
  if (lifecycle.outcome === 'failed') return view('failed')
  if (lifecycle.outcome === 'finished') return view('finished')
  if (lifecycle.outcome === 'stopped') return view(shownDone(task) ? 'finished' : 'stopped')
  if (lifecycle.state === 'queued') return shownDone(task) ? view('finished') : view('waiting', say('Not started yet'))
  return view('working', lifecycle.goal ? say('Working toward its goal') : undefined)
}

export type ThreadNoteEvent = Extract<
  AgentEvent,
  { kind: 'thread-archived' } | { kind: 'thread-done' } | { kind: 'thread-room-started' }
>

/** What happened to a thread, as it stands now: `ending` waits for a turn to end, `kept` was taken back. */
export type ThreadNoteKind = Extract<EventMark, 'started' | 'done' | 'ending' | 'archived' | 'kept'>

/**
 * The line a thread leaves when an agent marked it done, Ramu archived it, or when it started after waiting for room, and
 * whether it can still be undone. `text` is the whole line, for a screen reader; the row shows `kind`'s own label before
 * the title, so a long title never cuts off what happened. `task` is the thread as it is now: restored or reopened since
 * reads as undone, and one marked done that was archived since is no longer this line's to undo (`changed`).
 */
export function threadNote(
  event: ThreadNoteEvent,
  task: Pick<Task, 'status' | 'doneAt'> | undefined,
  undone = false,
): { kind: ThreadNoteKind; text: string; values: Record<string, string>; undoable: boolean; changed?: true } {
  const values = { '0': event.title }
  if (event.kind === 'thread-room-started') return { kind: 'started', text: '“{0}” started.', values, undoable: false }
  const done = event.kind === 'thread-done'
  const applied = !undone && (task === undefined || (done ? !!task.doneAt : task.status === 'archived'))
  if (!applied && (undone || !(done && event.afterTurn)))
    return { kind: 'kept', text: 'Kept “{0}” open.', values, undoable: false }
  if (!applied) return { kind: 'ending', text: 'Marks “{0}” done when this turn ends.', values, undoable: true }
  if (!done) return { kind: 'archived', text: 'Archived “{0}”.', values, undoable: true }
  const changed = task?.status === 'archived'
  return {
    kind: 'done',
    // A newer host may give a reason this app does not know yet.
    text: (event.reason && DONE_REASON_LINES[event.reason]) ?? 'Marked “{0}” done.',
    values,
    undoable: !changed,
    ...(changed ? { changed } : {}),
  }
}
