import type { ChatGoal } from '../types/goal'
import type { QueuedCommand, Task, ThreadHold, TitleSource } from '../types/workspace'
import { goalHold } from './goalHold'
import { commandLine } from './commandLine'

/** What a thread list shows for one thread. `short` and `full` are catalog keys, translated where they are shown. */
export interface ThreadStatus {
  kind:
    | 'working'
    | 'goal'
    | 'verifying'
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
  values?: Record<string, string | number>
  /** What lets the thread continue, when that is up to the person; a catalog key like the others. */
  next?: string
}

/**
 * A heavy command waiting for room: how many are ahead, as its row and the thread's state both say it. `running` of
 * `limit` run now.
 */
export function queuedCommandStatus(command: QueuedCommand, running: number, limit: number): ThreadStatus {
  const name = commandLine(command.command, 60)
  return {
    kind: 'waiting',
    short: command.ahead ? 'Waiting for room · {0} ahead' : 'Waiting for room · next in line',
    full: command.ahead
      ? 'Waiting for room to run {1} · {0} ahead · {2} of {3} heavy commands running'
      : 'Waiting for room to run {1} · next in line · {2} of {3} heavy commands running',
    values: { 0: command.ahead, 1: name, 2: running, 3: limit },
    next: 'It runs by itself when a heavy command ends, or choose Start now.',
  }
}

/** The thread's queued command an agent's call runs, so the call's row can say it waits; null when it does not. */
export function queuedCall(hold: ThreadHold | null | undefined, toolUseId: string): ThreadStatus | null {
  if (hold?.kind !== 'command') return null
  const command = hold.commands.find((entry) => entry.toolUseId === toolUseId)
  return command ? queuedCommandStatus(command, hold.running, hold.limit) : null
}

/** A thread waiting its turn on the screen or an app, or for room on its host; it goes on by itself. */
export function holdStatus(hold: ThreadHold): ThreadStatus {
  if (hold.kind === 'command') {
    const first = hold.commands[0]!
    const status = queuedCommandStatus(first, hold.running, hold.limit)
    return hold.commands.length > 1
      ? {
          ...status,
          full: '{4} heavy commands waiting for room · {0} ahead of the first',
          values: { ...status.values, 4: hold.commands.length },
        }
      : status
  }
  if (hold.kind === 'room' && hold.why && hold.position) {
    const full = {
      agents: hold.next
        ? 'Next turn waits · {0} of {1} agents running · number {2} in line'
        : 'Waiting for room · {0} of {1} agents running · number {2} in line',
      memory: hold.next
        ? 'Next turn waits · low on memory · number {0} in line'
        : 'Waiting for room · low on memory · number {0} in line',
      processor: hold.next
        ? 'Next turn waits · processor busy · number {0} in line'
        : 'Waiting for room · processor busy · number {0} in line',
    }[hold.why]
    return {
      kind: 'waiting',
      short: hold.next ? 'Next turn waits' : 'Waiting for room',
      full,
      values:
        hold.why === 'agents' ? { 0: hold.running ?? 0, 1: hold.limit ?? 0, 2: hold.position } : { 0: hold.position },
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

/**
 * What a thread's start control offers, from the same task its sidebar row reads: **Start now** while its first turn
 * or a heavy command waits for room, **Continue now** while a later turn does, and nothing once its agent is at work or waits on the
 * person, so a card or notice read before the thread started never offers to start it again.
 */
export function roomAction(task: Pick<Task, 'status' | 'hold'> | undefined): 'start' | 'continue' | null {
  // Heavy commands wait while the agent works: Start now runs them at once.
  if (task?.hold?.kind === 'command') return 'start'
  if (task?.hold?.kind !== 'room' || task.status === 'running' || task.status === 'needs-input') return null
  return task.hold.next ? 'continue' : 'start'
}

/**
 * A turn that ended while the commands it said it waits on (tests, a build) still run is not finished: the thread
 * reads as running its checks, by name, and continues by itself when they end. Sub-agents still at work read as
 * working instead.
 */
function checksStatus(task: Pick<Task, 'status' | 'helperSummary'>): ThreadStatus | null {
  const helpers = task.helperSummary
  if (task.status === 'running' || !helpers?.commands || helpers.commands !== helpers.active) return null
  const names = helpers.commandNames?.join(', ')
  return {
    kind: 'checks',
    short: 'Checks running · {0}',
    full: names ? 'Checks running: {1}' : 'Checks running',
    values: { 0: helpers.commands, ...(names ? { 1: names } : {}) },
    next: 'It continues by itself when they finish.',
  }
}

/** The part of a goal that decides a status; a `ChatGoal` and a list summary both fit. */
type GoalLike = Pick<ChatGoal, 'status' | 'pausedBy'> & { verifying?: boolean }

/**
 * The one status a thread row, its popover and its accessible name agree on. The priority is the sidebar's: live
 * input (approvals first), a wait for the host (its turn on the screen, or room to start), live work, a provider hold, a failure, then what an unfinished goal needs, and last a
 * finished result not yet viewed. An active goal is unfinished between turns and while verification runs, so it never
 * reads as finished. A goal paused by the user, blocked, or at its turn limit stays distinct from a provider limit.
 * Null means nothing needs saying and the row shows its age. A host that is not connected shows last-known state, so
 * callers qualify it rather than hiding it.
 */
export function threadStatus(
  task: Pick<Task, 'status' | 'waitingUntil' | 'inputSummary' | 'executionState' | 'helperSummary' | 'hold'>,
  unread: boolean,
  goal?: GoalLike | null,
): ThreadStatus | null {
  const unfinished = goal && goal.status !== 'completed' ? goal : null
  const limit: ThreadStatus = { kind: 'limit', short: 'Limit reached', full: 'Limit reached' }
  if (task.inputSummary?.count)
    return task.inputSummary.approvals
      ? {
          kind: 'approval',
          short: 'Approval',
          full: 'Approval needed',
          next: 'Allow or deny to let the agent continue.',
        }
      : {
          kind: 'input',
          short: 'Needs input',
          full: 'Waiting for your input',
          next: 'Answer to let the agent continue.',
        }
  // Waiting its turn says more than "Working", and a start held for room is not finished or stopped.
  if (task.hold && (task.hold.kind !== 'room' || task.status !== 'running')) return holdStatus(task.hold)
  // Independent helper work keeps the thread working after its parent goes idle, even before the stored status catches up.
  if (task.status === 'running' || (task.helperSummary?.active && task.status !== 'needs-input')) {
    // A hold on the goal does not stop a turn the person started; with only helpers at work, the thread itself waits.
    if (goalHold(unfinished) === 'provider-limit' && task.status !== 'running') return limit
    const checks = checksStatus(task)
    if (checks) return checks
    if (unfinished?.status === 'active' && unfinished.verifying)
      return { kind: 'verifying', short: 'Verifying', full: 'Verifying goal' }
    return unfinished?.status === 'active'
      ? { kind: 'goal', short: 'Goal', full: 'Working toward goal' }
      : { kind: 'working', short: 'Working', full: 'Agent working' }
  }
  if (task.status === 'needs-input')
    return {
      kind: 'input',
      short: 'Needs input',
      full: 'Waiting for your input',
      next: 'Answer to let the agent continue.',
    }
  if (task.waitingUntil || goalHold(unfinished) === 'provider-limit') return limit
  if (task.status === 'failed')
    return { kind: 'failed', short: 'Failed', full: 'Agent failed', next: 'Retry, or send a message to continue.' }
  if (unfinished?.status === 'active' && unfinished.verifying)
    return { kind: 'verifying', short: 'Verifying', full: 'Verifying goal' }
  if (unfinished?.status === 'active') return { kind: 'goal', short: 'Goal', full: 'Working toward goal' }
  if (unfinished?.status === 'paused')
    return { kind: 'paused', short: 'Paused', full: 'Goal paused', next: 'Resume the goal to continue.' }
  if (unfinished?.status === 'blocked')
    return {
      kind: 'blocked',
      short: 'Needs input',
      full: 'Goal needs input',
      next: 'Reply with what the goal needs, then resume it.',
    }
  if (unfinished?.status === 'turn-limit')
    return {
      kind: 'turn-limit',
      short: 'Turn limit',
      full: 'Goal turn limit reached',
      next: 'Resume the goal to give it more turns.',
    }
  if (task.executionState === 'stopped')
    return {
      kind: 'stopped',
      short: 'Stopped',
      full: 'Agent stopped',
      next: 'Send a message to continue where it stopped.',
    }
  if (unread) return { kind: 'finished', short: 'Finished', full: 'Finished, not viewed yet' }
  return null
}

/**
 * Whether a status mark takes a goal's shape (a target) rather than the dot. Every status sits in the same place and
 * keeps its colour; only the shape says a goal is behind it. A finished run is a dot, since its goal is over.
 */
export const marksGoal = (status: ThreadStatus, goal?: GoalLike | null): boolean =>
  !!goal && goal.status !== 'completed' && status.kind !== 'finished'

/**
 * How much a status asks of the person, for marks that carry a tinted background (Needs you's round marks): amber while
 * it waits on them or on a usage limit, red when it failed, quiet otherwise. The same scale as the sidebar's dots.
 */
export function statusTone(status: ThreadStatus): 'warn' | 'bad' | 'neutral' {
  if (status.kind === 'failed') return 'bad'
  if (
    status.kind === 'approval' ||
    status.kind === 'input' ||
    status.kind === 'blocked' ||
    status.kind === 'turn-limit' ||
    status.kind === 'limit'
  )
    return 'warn'
  return 'neutral'
}

/**
 * Where a thread goes in a list of the threads a chat looks after: 0 when it needs the person (input, approval, a limit,
 * a failure), 1 while it works or waits its turn, 2 once it only finished or stopped and waits to be marked done.
 */
export function attentionRank(
  task: Pick<Task, 'status' | 'waitingUntil' | 'inputSummary' | 'executionState' | 'helperSummary' | 'hold'>,
): 0 | 1 | 2 {
  const status = threadStatus(task, false)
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
