import type { StatusKind } from '../tokens'
import { ordinal, type Ordinal } from '../i18n'
import type { QueuedCommand, RoomHolders, Task, ThreadHold, TitleSource } from '../types/workspace'
import type { UsageReading } from '../types/usage'
import { providerName } from '../providers/providers'
import { commandLine } from './commandLine'
import { isMovableCall } from './workRow'
import type { AgentEvent } from '../types'
import type { AgentStep } from './agentActivity'
import { heavyPart, type RemoteKind } from '../heavyCommands'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask, type LifecycleWait } from './threadLifecycle'
import { threadWaitOver } from './waitedThreads'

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
}

/**
 * A command as a waiting line names it: what it does in the agent's words, else the part of its line that makes it
 * heavy, never the `set -e` or `cd` a script opens with.
 */
const commandName = ({ command, description }: { command: string; description?: string }): string =>
  commandLine(description || heavyPart(command) || command, 60)

/**
 * A heavy command waiting for room: its place in line, as its row and the thread's state both say it, in the words and
 * value slots a thread waiting for room uses (`{2}` the place, `{0}` of `{1}` running). `ahead` counts the commands
 * before it.
 */
export function queuedCommandStatus(command: QueuedCommand, running: number, limit: number, app = false): ThreadStatus {
  return {
    kind: 'waiting',
    short: 'Waiting for room · {2}',
    full: app
      ? 'Waiting for room: {3} · {2} in line · {0} of {1} app or browser launches running'
      : 'Waiting for room: {3} · {2} in line · {0} of {1} heavy commands running',
    values: { 0: running, 1: limit, 2: ordinal(command.ahead + 1), 3: commandName(command) },
    next: app
      ? 'It runs by itself when the app or browser another thread launched closes, or choose Start now.'
      : 'It runs by itself when a heavy command ends, or choose Start now.',
  }
}

/** The thread's queued command an agent's call runs, so the call's row can say it waits; null when it does not. */
export function queuedCall(hold: ThreadHold | null | undefined, toolUseId: string): ThreadStatus | null {
  if (hold?.kind !== 'command') return null
  const command = hold.commands.find((entry) => entry.toolUseId === toolUseId)
  return command ? queuedCommandStatus(command, hold.running, hold.limit, hold.app) : null
}

/** A thread waiting its turn on the screen or an app, or for room on its host; it goes on by itself. */
export function holdStatus(hold: ThreadHold): ThreadStatus {
  if (hold.kind === 'command') {
    const first = hold.commands[0]!
    const status = queuedCommandStatus(first, hold.running, hold.limit, hold.app)
    return hold.commands.length > 1
      ? {
          ...status,
          full: '{4} heavy commands waiting for room · the first is {2} in line',
          values: { ...status.values, 4: hold.commands.length },
        }
      : status
  }
  if (hold.kind === 'room' && hold.paused)
    return {
      kind: 'waiting',
      short: 'Paused · host busy',
      full:
        hold.paused.why === 'memory'
          ? hold.paused.commands > 1
            ? 'Paused {0} heavy commands · low on memory'
            : 'Paused a heavy command · low on memory'
          : hold.paused.commands > 1
            ? 'Paused {0} heavy commands · processor busy'
            : 'Paused a heavy command · processor busy',
      values: { 0: hold.paused.commands },
      next: 'It resumes by itself when the host has room, or choose Resume now.',
    }
  if (hold.kind === 'room' && hold.why && hold.position) {
    const full = {
      agents: hold.next
        ? 'Next turn waits · {2} in line · {0} of {1} agents running'
        : 'Waiting for room · {2} in line · {0} of {1} agents running',
      memory: hold.next
        ? 'Next turn waits · {2} in line · low on memory'
        : 'Waiting for room · {2} in line · low on memory',
      processor: hold.next
        ? 'Next turn waits · {2} in line · processor busy'
        : 'Waiting for room · {2} in line · processor busy',
      disk: hold.next
        ? 'Next turn waits · {2} in line · disk nearly full'
        : 'Waiting for room · {2} in line · disk nearly full',
    }[hold.why]
    return {
      kind: 'waiting',
      short: hold.next ? 'Next turn waits · {2}' : 'Waiting for room · {2}',
      full,
      values: { 0: hold.running ?? 0, 1: hold.limit ?? 0, 2: ordinal(hold.position) },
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
 * Summarizes what currently holds room on the host ("3 agents working, 2 commands") and the distinct thread titles
 * holding it (at most `maxThreads`, with "+N" when clipped). Null when no holders were reported or none hold room.
 */
export function roomHoldersSummary(
  holders: RoomHolders | undefined,
  translate: (key: string, values?: Record<string, string | number | Ordinal>) => string,
  options: { app?: boolean; maxThreads?: number } = {},
): { counts: string; threads: string[]; threadsLabel: string } | null {
  if (!holders) return null
  const parts: string[] = []
  const agents = holders.agents ?? []
  const commands = holders.commands ?? []
  const servers = holders.servers ?? []
  const devices = holders.devices ?? []
  if (agents.length > 0)
    parts.push(
      agents.length === 1 ? translate('1 agent working') : translate('{0} agents working', { 0: agents.length }),
    )
  if (commands.length > 0)
    parts.push(
      options.app
        ? commands.length === 1
          ? translate('1 app open')
          : translate('{0} apps open', { 0: commands.length })
        : commands.length === 1
          ? translate('1 command')
          : translate('{0} commands', { 0: commands.length }),
    )
  if (servers.length > 0)
    parts.push(servers.length === 1 ? translate('1 dev server') : translate('{0} dev servers', { 0: servers.length }))
  if (devices.length > 0)
    parts.push(devices.length === 1 ? translate('1 test device') : translate('{0} test devices', { 0: devices.length }))
  if (!parts.length) return null
  const seen = new Set<string>()
  const threads: string[] = []
  for (const list of [commands, agents, servers, devices])
    for (const item of list) {
      const title = item.title.trim()
      if (!title || seen.has(item.taskId)) continue
      seen.add(item.taskId)
      threads.push(title)
    }
  const max = options.maxThreads ?? 3
  const shown = threads.slice(0, max)
  const extra = threads.length - shown.length
  const threadsLabel = extra > 0 ? `${shown.join(', ')} +${extra}` : shown.join(', ')
  return { counts: parts.join(', '), threads, threadsLabel }
}

/** A thread's waiting commands, then which thread's command holds the slot they wait for. */
function heldCommandLead(
  hold: Extract<ThreadHold, { kind: 'command' }>,
  translate: (key: string, values?: Record<string, string | number | Ordinal>) => string,
  counts: string,
): string {
  const waiting =
    hold.commands.length > 1
      ? translate('{0} heavy commands waiting for room', { 0: hold.commands.length })
      : translate('Waiting for room: {0}', { 0: commandName(hold.commands[0]!) })
  const [holder, ...others] = hold.holders?.commands ?? []
  if (!holder?.command) return `${waiting} · ${counts}`
  const values = { 0: holder.title, 1: commandName({ ...holder, command: holder.command }), 2: others.length }
  const held = others.length
    ? translate('“{0}” is running {1}, and {2} more', values)
    : translate('“{0}” is running {1}', values)
  return `${waiting} · ${held}`
}

/**
 * Formatted wait text for desktop and phone cards: names what holds the room (with the holding thread titles) and how
 * long it has waited, falling back to `holdStatus(hold).full` when the host did not report holders.
 */
export function holdWaitText(
  hold: ThreadHold,
  translate: (key: string, values?: Record<string, string | number | Ordinal>) => string,
  now = Date.now(),
): { line: string; compact: string; holders: string | null; threads: string | null; elapsed: string | null } {
  const status = holdStatus(hold)
  const elapsed = hold.kind === 'room' || hold.kind === 'command' ? waitDuration(hold.since, now) : null
  const summary =
    hold.kind === 'room' && !hold.paused && (!hold.why || hold.why === 'agents')
      ? roomHoldersSummary(hold.holders, translate)
      : hold.kind === 'command'
        ? roomHoldersSummary(hold.holders, translate, { app: hold.app })
        : null
  const base = translate(status.full, status.values)
  if (!summary) {
    const line = elapsed ? `${base} · ${elapsed}` : base
    const compactBase = translate(status.short, status.values)
    return {
      line,
      compact: elapsed ? `${compactBase} · ${elapsed}` : compactBase,
      holders: null,
      threads: null,
      elapsed,
    }
  }
  const lead =
    hold.kind === 'command'
      ? heldCommandLead(hold, translate, summary.counts)
      : hold.kind === 'room' && hold.next
        ? translate('Next turn waits: {0}', { 0: summary.counts })
        : translate('Waiting for room: {0}', { 0: summary.counts })
  const place =
    hold.kind === 'command'
      ? translate('{0} in line', { 0: ordinal(hold.commands[0]!.ahead + 1) })
      : hold.kind === 'room' && hold.position
        ? translate('{0} in line', { 0: ordinal(hold.position) })
        : null
  const withThreads = summary.threadsLabel && hold.kind !== 'command' ? `${lead} (${summary.threadsLabel})` : lead
  const line = [withThreads, place, elapsed].filter(Boolean).join(' · ')
  const compact = [lead, elapsed].filter(Boolean).join(' · ')
  return {
    line,
    compact,
    holders: summary.counts,
    threads: summary.threadsLabel || null,
    elapsed,
  }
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
  'goal-paused': { kind: 'paused', short: 'Paused', full: 'Goal paused', next: 'Resume the goal to continue.' },
  'goal-blocked': {
    kind: 'blocked',
    short: 'Blocked',
    full: 'Goal blocked',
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
  switch (wait.on) {
    case 'person':
      return wait.why === 'goal-blocked' && reason
        ? { ...PERSON_STATUS[wait.why], full: 'Blocked: {0}', values: { 0: reason } }
        : PERSON_STATUS[wait.why]
    case 'room':
      return holdStatus(wait.hold)
    case 'limit':
      return { kind: 'limit', short: 'Limit reached', full: 'Limit reached' }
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
    full: 'Waiting for CI to finish. It holds no agent slot.',
  },
  eas: {
    short: 'Waiting for EAS build',
    timed: 'Waiting for EAS build · {0}',
    full: 'Waiting for the EAS build to finish. It holds no agent slot.',
  },
  deploy: {
    short: 'Waiting for deploy',
    timed: 'Waiting for deploy · {0}',
    full: 'Waiting for the deploy to finish. It holds no agent slot.',
  },
  upload: {
    short: 'Waiting for upload',
    timed: 'Waiting for upload · {0}',
    full: 'Waiting for the upload to finish. It holds no agent slot.',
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

/**
 * The one status a thread row, its popover and its accessible name agree on: a view of the thread's lifecycle state
 * (`threadLifecycle`) plus whether its result was viewed. Live input comes first, then a wait on the host, live work,
 * a provider hold, a failure, what an unfinished goal needs, and last a finished result not yet viewed. Null means
 * nothing needs saying and the row shows its age. A host that is not connected shows last-known state, so callers
 * qualify it rather than hiding it.
 */
export function threadStatus(
  task: LifecycleTask & Pick<Task, 'step'> & Partial<Pick<Task, 'waitingOn' | 'queueHeld'>>,
  unread: boolean,
  goal?: GoalLike | null,
  now = Date.now(),
): ThreadStatus | null {
  const lifecycle = threadLifecycle(task, goal)
  const finished: ThreadStatus | null = unread
    ? { kind: 'finished', short: 'Finished', full: 'Finished, not viewed yet' }
    : null
  // A paused queue keeps a thread at rest from carrying on, which says more than how its last turn ended.
  const rested: ThreadStatus | null =
    task.queueHeld && !task.doneAt
      ? {
          kind: 'paused',
          short: 'Paused',
          full: 'Queued messages paused',
          next: 'Resume the queue to continue.',
        }
      : finished
  switch (lifecycle.state) {
    case 'waiting':
    case 'queued':
      // Every thread it waited on has ended without reporting yet: it no longer waits, whatever the follow-up says.
      if (lifecycle.waiting?.on === 'thread' && threadWaitOver(task.waitingOn)) return rested
      // Reports from the threads it waits on would only join the paused queue.
      if (lifecycle.waiting?.on === 'thread' && rested?.kind === 'paused') return rested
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
      if (task.step?.remote) return remoteWaitStatus(task.step.remote, now)
      if (lifecycle.goal) return { kind: 'goal', short: 'Goal', full: 'Working toward goal' }
      return { kind: 'working', short: 'Working', full: 'Agent working' }
    default:
      return rested
  }
}

/**
 * How much a status asks of the person, for marks that carry a tinted background (Needs you's round marks): amber while
 * it waits on them or on a usage limit, red when it failed, quiet otherwise. The same scale as the sidebar's dots.
 */
export function statusTone(status: ThreadStatus): 'warn' | 'bad' | 'neutral' {
  if (status.kind === 'failed') return 'bad'
  if (status.kind === 'approval' || status.kind === 'input' || status.kind === 'turn-limit' || status.kind === 'limit')
    return 'warn'
  return 'neutral'
}

/**
 * The status glyph a thread status draws (`tokens.ts`): running while it works or checks, needs you while it waits on
 * the person or a limit, failed, done once it finished, and idle when it stopped, paused or waits its turn.
 */
export function statusKind(status: ThreadStatus): StatusKind {
  if (status.kind === 'failed') return 'failed'
  // A usage limit is waited out: amber where it is described, never the mark of something that needs the person.
  if (status.kind !== 'limit' && statusTone(status) === 'warn') return 'needs-you'
  if (status.kind === 'working' || status.kind === 'goal' || status.kind === 'checks') return 'running'
  return status.kind === 'finished' ? 'done' : 'idle'
}

/**
 * Where a thread goes in a list of the threads a chat looks after: 0 when it needs the person (input, approval, a limit,
 * a failure), 1 while it works or waits its turn, 2 once it only finished or stopped and waits to be marked done. An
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

/**
 * The newest command of the running turn that can be sent to the background, for the status line while tool calls are
 * hidden and no row carries the button.
 */
export function latestMovableCall(
  events: readonly AgentEvent[],
  running: (toolUseId: string) => boolean,
  hold: ThreadHold | null | undefined,
): string | null {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (
      event.kind === 'tool-use' &&
      running(event.toolUseId) &&
      isMovableCall(event.name, !!queuedCall(hold, event.toolUseId))
    )
      return event.toolUseId
    if (event.kind === 'result' || (event.kind === 'user' && !event.steered)) break
  }
  return null
}
