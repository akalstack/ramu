import type { StatusKind } from '../tokens'
import { ordinal, type Ordinal } from '../i18n'
import type { PausedCommands, QueuedCommand, Task, ThreadHold, TitleSource } from '../types/workspace'
import { PAUSED_REASONS, waitReason, type WaitReason } from '../resources'
import type { UsageReading } from '../types/usage'
import { providerName } from '../providers/providers'
import { commandLine } from './commandLine'
import type { AgentStep } from './agentActivity'
import { heavyPart, type RemoteKind } from '../heavyCommands'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask, type LifecycleWait } from './threadLifecycle'
import { goalWaitWords } from './goalHold'
import { threadWaitOver } from './waitedThreads'
import { waitDelay } from './delayedStatus'

/** What a thread list shows for one thread. `short` and `full` are catalog keys, translated where they are shown. */
export interface ThreadStatus {
  kind:
    | 'working'
    | 'goal'
    | 'approval'
    | 'input'
    | 'limit'
    | 'failed'
    | 'stopped'
    | 'paused'
    | 'blocked'
    | 'turn-limit'
    | 'finished'
    | 'waiting'
    | 'checks'
  short: string
  full: string
  /** Values for `{0}`-style places in `short` and `full`. */
  values?: Record<string, string | number | Ordinal>
  /** What lets the thread continue, when that is up to the person; a catalog key like the others. */
  next?: string
  /** When the wait for room began, or when a usage limit ends, for the rows that say so (`rowWait`). */
  since?: number
  until?: number
  /** The limit ends at `until`, but auto-resume is off, so the thread does not go on by itself. */
  stops?: true
}

/**
 * A command as a waiting line names it: what it does in the agent's words, else the part of its line that makes it
 * heavy, never the `set -e` or `cd` a script opens with.
 */
const commandName = ({ command, description }: { command: string; description?: string }): string =>
  commandLine(description || heavyPart(command) || command, 60)

/** Commands the host suspended, by name where it says which they are, as a copy key with its values. */
export function pausedReason({ commands, why, names }: Omit<PausedCommands, 'since'>): {
  text: string
  values: Record<string, string | number>
} {
  // Only a host still on 1.1 pauses for the processor.
  if (why === 'processor') return { text: PAUSED_REASONS.processor, values: {} }
  const [name] = names ?? []
  if (commands > 1) return { text: 'Paused to free memory: {0} commands', values: { 0: commands } }
  return name
    ? { text: 'Paused to free memory: {4}', values: { 4: commandName({ command: name }) } }
    : { text: PAUSED_REASONS.memory, values: {} }
}

type Waits = 'command' | 'commands' | 'next' | 'start'

/**
 * What waits, why and its place in line, in full: `{2}` is the place, `{3}` a full disk's name, `{4}` the command and
 * `{5}` how many commands wait. Whole sentences, so each language orders them its own way.
 */
const WAITS_IN_FULL: Record<Waits, Record<WaitReason | 'named-disk', string>> = {
  start: {
    agents: 'Waiting for room · {2} in line',
    memory: 'Waiting for memory · {2} in line',
    processor: 'Waiting for the processor · {2} in line',
    disk: 'Waiting for disk space · {2} in line',
    'named-disk': 'Waiting for space on {3} · {2} in line',
  },
  next: {
    agents: 'Next turn waits for room · {2} in line',
    memory: 'Next turn waits for memory · {2} in line',
    processor: 'Next turn waits for the processor · {2} in line',
    disk: 'Next turn waits for disk space · {2} in line',
    'named-disk': 'Next turn waits for space on {3} · {2} in line',
  },
  command: {
    agents: 'Waiting for room: {4} · {2} in line',
    memory: 'Waiting for memory: {4} · {2} in line',
    processor: 'Waiting for the processor: {4} · {2} in line',
    disk: 'Waiting for disk space: {4} · {2} in line',
    'named-disk': 'Waiting for space on {3}: {4} · {2} in line',
  },
  commands: {
    agents: 'Waiting for room: {5} commands · the first is {2} in line',
    memory: 'Waiting for memory: {5} commands · the first is {2} in line',
    processor: 'Waiting for the processor: {5} commands · the first is {2} in line',
    disk: 'Waiting for disk space: {5} commands · the first is {2} in line',
    'named-disk': 'Waiting for space on {3}: {5} commands · the first is {2} in line',
  },
}

const waitsInFull = (what: Waits, { why, disk }: { why?: WaitReason; disk?: string }) =>
  WAITS_IN_FULL[what][why === 'disk' && disk ? 'named-disk' : (why ?? 'agents')]

/**
 * A command waiting for room, as its row and the thread's state both say it, in the words a thread waiting for
 * room uses. `ahead` counts the commands before it.
 */
export function queuedCommandStatus(
  command: QueuedCommand,
  hold: Pick<Extract<ThreadHold, { kind: 'command' }>, 'why' | 'disk'>,
): ThreadStatus {
  const reason = waitReason({ ...hold, why: hold.why ?? 'agents' })
  return {
    kind: 'waiting',
    short: reason.text,
    full: waitsInFull('command', hold),
    values: { ...reason.values, 2: ordinal(command.ahead + 1), 4: commandName(command) },
    next: 'It runs by itself when there is room, or choose Start now.',
  }
}

/** The thread's queued command an agent's call runs, so the call's row can say it waits; null when it does not. */
export function queuedCall(hold: ThreadHold | null | undefined, toolUseId: string): ThreadStatus | null {
  if (hold?.kind !== 'command') return null
  const command = hold.commands.find((entry) => entry.toolUseId === toolUseId)
  return command ? queuedCommandStatus(command, hold) : null
}

/** A thread waiting its turn on the screen or an app, or for room on its host; it goes on by itself. */
export function holdStatus(hold: ThreadHold): ThreadStatus {
  if (hold.kind === 'command') {
    const first = hold.commands[0]!
    const status = queuedCommandStatus(first, hold)
    return hold.commands.length > 1
      ? {
          ...status,
          full: waitsInFull('commands', hold),
          values: { ...status.values, 5: hold.commands.length },
        }
      : status
  }
  if (hold.kind === 'room' && hold.paused) {
    const { text, values } = pausedReason(hold.paused)
    return {
      kind: 'waiting',
      short: PAUSED_REASONS[hold.paused.why],
      full: text,
      values,
      next: 'It resumes by itself when the host has room, or choose Resume now.',
    }
  }
  if (hold.kind === 'room' && hold.why && hold.position) {
    const reason = waitReason({ ...hold, why: hold.why })
    return {
      kind: 'waiting',
      short: hold.next ? 'Next turn waits' : reason.text,
      full: waitsInFull(hold.next ? 'next' : 'start', hold),
      values: { ...reason.values, 2: ordinal(hold.position) },
      next: hold.next
        ? 'It continues by itself when there is room, or choose Continue now.'
        : 'It starts by itself when there is room, or choose Start now.',
    }
  }
  if (hold.kind === 'room')
    return hold.next
      ? {
          kind: 'waiting',
          short: 'Next turn waits',
          full:
            hold.host === 'mac' ? 'Next turn waits for room on this Mac' : 'Next turn waits for room on this computer',
          next: 'It continues by itself when there is room, or choose Continue now.',
        }
      : {
          kind: 'waiting',
          short: 'Waiting for room',
          full: hold.host === 'mac' ? 'Waiting for room on this Mac' : 'Waiting for room on this computer',
          next: 'It starts by itself when there is room, or choose Start now.',
        }
  if (hold.kind === 'app')
    return {
      kind: 'waiting',
      short: 'Waiting for {0}',
      full: 'Waiting for {0} · number {1} in line',
      values: { 0: hold.app, 1: hold.position },
    }
  return {
    kind: 'waiting',
    short: 'Waiting for the screen',
    full: 'Waiting for the screen · number {0} in line',
    values: { 0: hold.position },
  }
}

/** Short elapsed duration for a wait ("45s", "3m", "1h 5m"), or null before one second has passed. */
export function waitDuration(since: number | undefined, now = Date.now()): string | null {
  if (since === undefined) return null
  const ms = now - since
  if (ms < 1000) return null
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

/**
 * Why something waits, each with how long it has waited: `line` with its place in line, `compact` without, and `full`
 * also naming the commands that wait.
 */
export function holdWaitText(
  hold: ThreadHold,
  translate: (key: string, values?: Record<string, string | number | Ordinal>) => string,
  now = Date.now(),
): { line: string; compact: string; full: string } {
  const status = holdStatus(hold)
  const line = hold.kind === 'command' ? waitsInFull('start', hold) : status.full
  const elapsed = hold.kind === 'room' || hold.kind === 'command' ? waitDuration(hold.since, now) : null
  const timed = (text: string) => [translate(text, status.values), elapsed].filter(Boolean).join(' · ')
  return { line: timed(line), compact: timed(status.short), full: timed(status.full) }
}

/**
 * A waiting start whose model is at a usage limit: the limit, as the message box's chip names it, then what the thread
 * does if it still is once there is room (moves down the fallback order, or waits for the reset). Catalog keys with
 * their values; `window` is the reading's window label and `resets` its reset time, both already in the reader's words.
 */
export function limitedStartNote(
  reading: Pick<UsageReading, 'provider'>,
  autoFallback: boolean | undefined,
  window: string,
  resets: string | null,
): { text: string; values?: Record<string, string> }[] {
  const name = providerName(reading.provider)
  return [
    resets
      ? { text: '{0} {1} limit reached, resets {2}', values: { 0: name, 1: window, 2: resets } }
      : { text: '{0} {1} limit reached', values: { 0: name, 1: window } },
    {
      text: autoFallback
        ? 'If it still is when there is room, it starts on the next model in your fallback order.'
        : 'If it still is when there is room, it waits for the reset. Pick another model below to start on that instead.',
    },
  ]
}

export type RoomAction = 'start' | 'continue' | 'resume'

/** The words on a thread's start control, to translate. */
export const roomActionLabel = (action: RoomAction): string =>
  action === 'continue' ? 'Continue now' : action === 'resume' ? 'Resume now' : 'Start now'

/**
 * What a thread's start control offers, from the same task its sidebar row reads: **Start now** while its first turn
 * or a heavy command waits for room, **Continue now** while a later turn does, **Resume now** while the host holds its commands suspended, and nothing once its agent is at work or waits on the
 * person, so a card or notice read before the thread started never offers to start it again.
 */
export function roomAction(task: Pick<Task, 'status' | 'hold'> | undefined): RoomAction | null {
  // Heavy commands wait while the agent works: Start now runs them at once.
  if (task?.hold?.kind === 'command') return 'start'
  // Commands the host suspended under pressure: Resume now lets them go on, and they are not suspended again.
  if (task?.hold?.kind === 'room' && task.hold.paused) return 'resume'
  if (task?.hold?.kind !== 'room' || task.status === 'running' || task.status === 'needs-input') return null
  return task.hold.next ? 'continue' : 'start'
}

/** The part of a goal that decides a status; a `ChatGoal` and a list summary both fit. */
type GoalLike = LifecycleGoal

const PERSON_STATUS: Record<Extract<LifecycleWait, { on: 'person' }>['why'], ThreadStatus> = {
  approval: {
    kind: 'approval',
    short: 'Approval',
    full: 'Approval needed',
    next: 'Allow or deny to let the agent continue.',
  },
  input: {
    kind: 'input',
    short: 'Needs input',
    full: 'Waiting for your input',
    next: 'Answer to let the agent continue.',
  },
  'goal-paused': { kind: 'paused', short: 'Paused', full: 'Paused', next: 'Resume the goal to continue.' },
  'queue-paused': {
    kind: 'paused',
    short: 'Paused',
    full: 'Queued messages paused',
    next: 'Resume the queue to continue.',
  },
  'goal-blocked': {
    kind: 'blocked',
    short: 'Blocked',
    full: 'Blocked',
    next: 'Resume the goal, or send a message with what it needs.',
  },
  'turn-limit': {
    kind: 'turn-limit',
    short: 'Turn limit',
    full: 'Goal turn limit reached',
    next: 'Resume the goal to give it more turns.',
  },
}

/** What a lifecycle wait reads as in a list; null for a wait the list says nothing about. */
function waitStatus(wait: LifecycleWait, reason?: string): ThreadStatus | null {
  if ('goal' in wait && wait.goal) {
    const { label, values } = goalWaitWords(wait.goal)
    return {
      kind: wait.on === 'checks' && wait.commands ? 'checks' : 'waiting',
      short: label,
      full: label,
      ...(values ? { values } : {}),
      next: 'It continues by itself.',
    }
  }
  switch (wait.on) {
    case 'person':
      if (wait.why === 'queue-paused' && wait.stopped)
        return { ...PERSON_STATUS[wait.why], full: 'Messages paused: you stopped this thread' }
      return wait.why === 'goal-blocked' && reason
        ? { ...PERSON_STATUS[wait.why], full: 'Blocked: {0}', values: { 0: reason } }
        : PERSON_STATUS[wait.why]
    case 'room': {
      const status = holdStatus(wait.hold)
      const since = 'since' in wait.hold ? wait.hold.since : undefined
      return since === undefined ? status : { ...status, since }
    }
    case 'paused':
      return { kind: 'paused', short: 'Paused', full: 'Paused', next: 'Resume the project to continue.' }
    case 'limit':
      // Tried again every few minutes, so when is not worth a word.
      if (wait.why === 'network') return { kind: 'waiting', short: 'Connection lost', full: 'Connection lost' }
      return {
        kind: 'limit',
        short: 'Limit reached',
        full: 'Limit reached',
        ...(wait.until ? { until: wait.until } : {}),
        ...(wait.why === 'stops' ? { stops: true } : {}),
      }
    case 'checks': {
      // A turn that ended while its pull request's CI checks run is idle on this host: not busy, no agent slot.
      if (!wait.commands) return { kind: 'waiting', short: 'Waiting for checks', full: 'Waiting for checks' }
      // A turn that ended while the commands it said it waits on still run is not finished: it reads as running its
      // checks, by name, and continues by itself when they end.
      const names = wait.names?.join(', ')
      return {
        kind: 'checks',
        short: 'Checks running · {0}',
        full: names ? 'Checks running: {1}' : 'Checks running',
        values: { 0: wait.commands, ...(names ? { 1: names } : {}) },
        next: 'It continues by itself when they finish.',
      }
    }
    case 'thread':
      return wait.title
        ? { kind: 'waiting', short: 'Waiting on "{0}"', full: 'Waiting on "{0}"', values: { 0: wait.title } }
        : { kind: 'waiting', short: 'Waiting on another thread', full: 'Waiting on another thread' }
  }
}

/** Copy keys for a thread whose turn only waits on work elsewhere; `{0}` is how long it has waited. */
export const REMOTE_WAITS: Record<RemoteKind, { short: string; timed: string; full: string }> = {
  ci: {
    short: 'Waiting for CI',
    timed: 'Waiting for CI · {0}',
    full: 'Waiting for CI to finish.',
  },
  eas: {
    short: 'Waiting for EAS build',
    timed: 'Waiting for EAS build · {0}',
    full: 'Waiting for the EAS build to finish.',
  },
  deploy: {
    short: 'Waiting for deploy',
    timed: 'Waiting for deploy · {0}',
    full: 'Waiting for the deploy to finish.',
  },
  upload: {
    short: 'Waiting for upload',
    timed: 'Waiting for upload · {0}',
    full: 'Waiting for the upload to finish.',
  },
}

/** "Waiting for CI · 3m": what a thread says while its turn stands on a call that only waits on remote work. */
export function remoteWaitStatus(remote: NonNullable<AgentStep['remote']>, now = Date.now()): ThreadStatus {
  const copy = REMOTE_WAITS[remote.kind]
  const minutes = remote.since ? Math.floor((now - remote.since) / 60_000) : 0
  if (minutes < 1) return { kind: 'waiting', short: copy.short, full: copy.full }
  const waited = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
  return { kind: 'waiting', short: copy.timed, full: copy.full, values: { 0: waited } }
}

/** A thread at work, as its row says it. */
export const WORKING_STATUS: ThreadStatus = { kind: 'working', short: 'Working', full: 'Agent working' }

/**
 * A turn's or its commands' wait for room on its host, with when it began; null for any other wait. Most last a moment,
 * so a row says `WORKING_STATUS` until one is worth saying (`waitDelay`).
 */
export function turnWait(task: LifecycleTask, goal?: GoalLike | null): { since?: number } | null {
  const wait = threadLifecycle(task, goal).waiting
  if (wait?.on !== 'room') return null
  const { hold } = wait
  if (hold.kind === 'command') return { since: Math.max(hold.since ?? 0, task.turnPaused?.since ?? 0) || undefined }
  return hold.kind === 'room' && !hold.paused ? { since: hold.since } : null
}

/**
 * The one status a thread row, its popover and its accessible name agree on: a view of the thread's lifecycle state
 * (`threadLifecycle`) plus whether its result was viewed. Live input comes first, then a wait on the host, live work,
 * a provider hold, a failure, what an unfinished goal needs, and last a finished result not yet viewed. Null means
 * nothing needs saying and the row shows its age. A host that is not connected shows last-known state, so callers
 * qualify it rather than hiding it.
 */
export function threadStatus(
  task: LifecycleTask & Partial<Pick<Task, 'step' | 'waitingOn'>>,
  unread: boolean,
  goal?: GoalLike | null,
  now = Date.now(),
): ThreadStatus | null {
  const lifecycle = threadLifecycle(task, goal)
  const rested: ThreadStatus | null = unread
    ? { kind: 'finished', short: 'Finished', full: 'Finished, not viewed yet' }
    : null
  switch (lifecycle.state) {
    case 'waiting':
    case 'queued':
      // Every thread it waited on has ended without reporting yet: it no longer waits, whatever the follow-up says.
      if (lifecycle.waiting?.on === 'thread' && threadWaitOver(task.waitingOn)) return rested
      return lifecycle.waiting ? waitStatus(lifecycle.waiting, goal?.reason) : rested
    case 'running':
      if (lifecycle.outcome === 'failed')
        return { kind: 'failed', short: 'Failed', full: 'Agent failed', next: 'Retry, or send a message to continue.' }
      if (lifecycle.outcome === 'stopped')
        return {
          kind: 'stopped',
          short: 'Stopped',
          full: 'Agent stopped',
          next: 'Send a message to continue where it stopped.',
        }
      if (lifecycle.outcome === 'finished') return rested
      // A helper at work beside it keeps the thread working.
      if (task.step?.remote && !task.helperSummary?.active) return remoteWaitStatus(task.step.remote, now)
      if (lifecycle.goal) return { kind: 'goal', short: 'Goal', full: 'Working toward goal' }
      return WORKING_STATUS
    default:
      return rested
  }
}

/**
 * How a thread stands, the one rule its group, its counts and its colour follow on every surface:
 * - `needs-you`: it asks the person something, or failed.
 * - `working`: something runs now: its agent, a helper, or a command it waits on.
 * - `waiting`: nothing runs, and it goes on by itself later: at a usage limit's reset, once there is room or its turn
 *   on a screen, when another thread or checks elsewhere end, or at a set time.
 * - `blocked`: its goal goes on only once the person writes or resumes it, with nothing to answer.
 * - `paused`: the person holds it.
 * - `resting`: finished, stopped or never sent anything.
 */
export type ThreadStanding = 'needs-you' | 'working' | 'waiting' | 'blocked' | 'paused' | 'resting'

const STANDINGS: Record<ThreadStatus['kind'], ThreadStanding> = {
  approval: 'needs-you',
  input: 'needs-you',
  'turn-limit': 'needs-you',
  failed: 'needs-you',
  working: 'working',
  goal: 'working',
  checks: 'working',
  waiting: 'waiting',
  limit: 'waiting',
  blocked: 'blocked',
  paused: 'paused',
  stopped: 'resting',
  finished: 'resting',
}

export const statusStanding = (status: Pick<ThreadStatus, 'kind'> | null | undefined): ThreadStanding =>
  status ? STANDINGS[status.kind] : 'resting'

/** How a thread stands now. A wait for room only just begun still counts as work, as its row says (`turnWait`). */
export function threadStanding(
  task: Parameters<typeof threadStatus>[0],
  goal?: GoalLike | null,
  now = Date.now(),
): ThreadStanding {
  const since = turnWait(task, goal)?.since
  if (since !== undefined && now >= since && waitDelay(since, now) > 0) return 'working'
  return statusStanding(threadStatus(task, false, goal, now))
}

/**
 * How much a status asks of the person, for marks that carry a tinted background (Needs you's round marks): amber while
 * it waits on them, red when it failed, quiet otherwise. The same scale as the sidebar's dots.
 */
export function statusTone(status: ThreadStatus): 'warn' | 'bad' | 'neutral' {
  if (status.kind === 'failed') return 'bad'
  return statusStanding(status) === 'needs-you' ? 'warn' : 'neutral'
}

/**
 * The status glyph a thread status draws (`tokens.ts`): running while it works or checks, needs you while it waits on
 * the person, failed, done once it finished, and idle when it stopped, paused or waits.
 */
export function statusKind(status: ThreadStatus): StatusKind {
  if (status.kind === 'failed') return 'failed'
  const standing = statusStanding(status)
  if (standing === 'needs-you') return 'needs-you'
  if (standing === 'working') return 'running'
  return status.kind === 'finished' ? 'done' : 'idle'
}

/**
 * Where a thread goes in a list of the threads a chat looks after: 0 when it needs the person (input, approval, a
 * failure), 1 while it works or waits its turn, 2 once it only finished or stopped and waits to be marked done. An
 * unfinished goal counts, so a thread between a goal's turns still works.
 */
export function attentionRank(task: LifecycleTask, goal?: GoalLike | null): 0 | 1 | 2 {
  const status = threadStatus(task, false, goal)
  if (!status) return 2
  if (statusTone(status) !== 'neutral') return 0
  return status.kind === 'stopped' || status.kind === 'finished' ? 2 : 1
}

/**
 * The newer of two reads of the same task from one host. A read without a `snapshotAt` always replaces,
 * since nothing can order it; a late, older read never brings back work that has since stopped or finished.
 */
export function newerTaskSnapshot<T extends Pick<Task, 'snapshotAt'>>(current: T | undefined, incoming: T): T {
  if (!current || current.snapshotAt === undefined || incoming.snapshotAt === undefined) return incoming
  return incoming.snapshotAt >= current.snapshotAt ? incoming : current
}

/** Where a thread's title came from and whether Ramu may still change it, as English copy for `t()`. */
export function titleSourceNote(source: TitleSource | undefined): string | null {
  switch (source) {
    case 'manual':
      return 'Named by you. Ramu will not rename it.'
    case 'ai':
      return 'Named by Ramu. Rename it to keep your own title.'
    case 'provider':
      return 'Named by the provider. Rename it to keep your own title.'
    case 'prompt':
      return 'From your first message. Ramu may name it once the thread has more to go on.'
    default:
      return null
  }
}
