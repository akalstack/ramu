import type { ChatGoal } from '../types/goal'
import type { Task, ThreadHold } from '../types/workspace'
import type { DeliveryStep } from '../ship'
import { ordinal, type Ordinal } from '../i18n'
import { goalHold } from './goalHold'

/**
 * Where a thread is in its run, the one state every list, card, report and the phone reads:
 * `queued → running → waiting → verified → delivered → archived`. `failed`, `stopped` and `finished` are how a run
 * that no longer works ended, as `outcome` on `running`.
 */
export type LifecycleState = 'queued' | 'running' | 'waiting' | 'verified' | 'delivered' | 'archived'

/** What a waiting thread waits on, with what it refers to. New kinds of wait add a member here. */
export type LifecycleWait =
  /** The person: a question or approval, or a goal only they can resume. */
  | { on: 'person'; why: 'approval' | 'input' | 'goal-paused' | 'goal-blocked' | 'turn-limit'; requests?: number }
  /** Another thread, by its id here. */
  | { on: 'thread'; threadId: string; title?: string }
  /** Commands the agent said it waits on (tests, a build); it continues by itself when they end. */
  | { on: 'checks'; commands: number; names?: string[] }
  /** Its turn on the host: room to run, the screen, or an app, with its place in line. */
  | { on: 'room'; hold: ThreadHold }
  /** Every provider is at its usage limit; Ramu continues by itself at `until` when known. */
  | { on: 'limit'; until?: number }
  /** Its place in its repository's line to deliver, and the step under way once it is first. */
  | { on: 'delivery'; position: number; step?: DeliveryStep }

/**
 * Whether a wait asks something of the person. A goal they paused waits for them too, but on their own choice: it
 * shows as paused with Resume, and nothing counts it as needing them.
 */
export const asksPerson = (wait: LifecycleWait | undefined | null): boolean =>
  wait?.on === 'person' && wait.why !== 'goal-paused'

/** How a run that no longer works ended. */
export type LifecycleOutcome = 'finished' | 'failed' | 'stopped'

/** What the thread delivered, with where to see it. */
export interface LifecycleDelivery {
  via: 'pull-request' | 'merged' | 'pushed'
  /** The pull request's page, for a pull request. */
  url?: string
  number?: number
  /** The delivered commit, short, for pushed or landed work. */
  commit?: string
  /**
   * The base branch pushed work reached (a push of the thread's own branch is not delivered); the default branch it
   * landed on for merged work without a pull request.
   */
  branch?: string
}

export interface ThreadLifecycle {
  state: LifecycleState
  /** Set while `state` is `waiting`, and on `queued` when a hold says why it has not started. */
  waiting?: LifecycleWait
  /** Set on `running` once the run stopped working. */
  outcome?: LifecycleOutcome
  /** Set on `running` while it works toward a goal: still working, or checking that it was reached. */
  goal?: 'active' | 'verifying'
  /**
   * Facts the host observed, kept whatever the state, so a client that recomputes the state from fresher live parts
   * keeps them: the checks Ramu saw pass after the last change, and what was delivered.
   */
  verified?: { checks: string[] }
  delivered?: LifecycleDelivery
  /** Commits on its own branch that its base branch on the remote does not hold yet, so Deliver has work to take. */
  undelivered?: { commits: number }
}

/** The parts of a task the state is read from. */
export type LifecycleTask = Pick<
  Task,
  | 'status'
  | 'waitingUntil'
  | 'inputSummary'
  | 'executionState'
  | 'helperSummary'
  | 'hold'
  | 'pullRequest'
  | 'followUps'
  | 'delivery'
  | 'waitsOn'
  | 'doneAt'
>

/** The part of a goal that decides the state; a `ChatGoal` and a list summary both fit. */
export type LifecycleGoal = Pick<ChatGoal, 'status' | 'pausedBy'> &
  Partial<Pick<ChatGoal, 'closed'>> & {
    verifying?: boolean
  }

/** What only the host can observe: the checks it saw pass after the last change, and work pushed to the remote. */
export type LifecycleFacts = Pick<ThreadLifecycle, 'verified' | 'delivered' | 'undelivered'>

/** An open or merged pull request delivers the work; a closed one does not. */
function pullRequestDelivery(pr: LifecycleTask['pullRequest']): LifecycleDelivery | undefined {
  if (!pr || pr.state === 'closed') return undefined
  return { via: pr.state === 'merged' ? 'merged' : 'pull-request', url: pr.url, number: pr.number }
}

/**
 * The thread's one state, from its live parts (status, input, holds, helpers, goal, pull request) and what the host
 * observed (`facts`). The priority is the sidebar's: archived, input the person owes, a hold on the host, live work, a
 * provider limit, a failure, what an unfinished goal needs, a stop the person chose, then delivered, verified or
 * finished. `verified` needs checks the host saw pass after the last change, never the agent's word; `delivered` an open
 * or merged pull request, or new commits the remote has.
 */
export function threadLifecycle(
  task: LifecycleTask,
  goal?: LifecycleGoal | null,
  facts?: LifecycleFacts | null,
): ThreadLifecycle {
  const delivered = pullRequestDelivery(task.pullRequest) ?? facts?.delivered
  // A merged pull request or work on the base branch leaves nothing to deliver, whatever an older reading said.
  const landed = delivered?.via === 'merged'
  const known: Pick<ThreadLifecycle, 'verified' | 'delivered' | 'undelivered'> = {
    ...(facts?.verified ? { verified: facts.verified } : {}),
    ...(delivered ? { delivered } : {}),
    ...(facts?.undelivered && !landed ? { undelivered: facts.undelivered } : {}),
  }
  const with_ = (state: LifecycleState, more: Partial<ThreadLifecycle> = {}): ThreadLifecycle => ({
    state,
    ...more,
    ...known,
  })
  const waiting = (wait: LifecycleWait) => with_('waiting', { waiting: wait })
  if (task.status === 'archived') return with_('archived')
  // A done thread's goal is closed: it neither runs nor waits on the person, even as a host that closed none reports it.
  const unfinished = goal && goal.status !== 'completed' && !goal.closed && !task.doneAt ? goal : null
  const limitHold = goalHold(unfinished) === 'provider-limit'
  const limit = () => waiting({ on: 'limit', ...(task.waitingUntil ? { until: task.waitingUntil } : {}) })
  if (task.inputSummary?.count)
    return waiting({
      on: 'person',
      why: task.inputSummary.approvals ? 'approval' : 'input',
      requests: task.inputSummary.count,
    })
  // Waiting its turn says more than working, and a start held for room is not finished or stopped.
  if (task.hold && (task.hold.kind !== 'room' || task.status !== 'running'))
    return task.hold.kind === 'room' && !task.hold.next
      ? with_('queued', { waiting: { on: 'room', hold: task.hold } })
      : waiting({ on: 'room', hold: task.hold })
  // Independent helper work keeps the thread working after its parent goes idle, before the stored status catches up.
  const helpers = task.helperSummary
  if (task.status === 'running' || (helpers?.active && task.status !== 'needs-input')) {
    // A hold on the goal does not stop a turn the person started; with only helpers at work, the thread itself waits.
    if (limitHold && task.status !== 'running') return limit()
    // A turn that ended while the commands it waits on still run is not finished: it waits on its checks.
    if (task.status !== 'running' && helpers?.commands && helpers.commands === helpers.active)
      return waiting({
        on: 'checks',
        commands: helpers.commands,
        ...(helpers.commandNames?.length ? { names: helpers.commandNames } : {}),
      })
    return unfinished?.status === 'active'
      ? with_('running', { goal: unfinished.verifying ? 'verifying' : 'active' })
      : with_('running')
  }
  if (task.status === 'needs-input') return waiting({ on: 'person', why: 'input' })
  // Held until another thread is delivered: a start parked after it, or a message that waits for it.
  if (task.waitsOn)
    return waiting({
      on: 'thread',
      threadId: task.waitsOn.threadId,
      ...(task.waitsOn.title ? { title: task.waitsOn.title } : {}),
    })
  if (task.delivery)
    return waiting({
      on: 'delivery',
      position: task.delivery.position,
      ...(task.delivery.state === 'landing' && task.delivery.step ? { step: task.delivery.step } : {}),
    })
  if (task.waitingUntil || limitHold) return limit()
  if (task.status === 'failed') return with_('running', { outcome: 'failed' })
  if (unfinished?.status === 'active') return with_('running', { goal: unfinished.verifying ? 'verifying' : 'active' })
  if (unfinished?.status === 'paused') return waiting({ on: 'person', why: 'goal-paused' })
  if (unfinished?.status === 'blocked') return waiting({ on: 'person', why: 'goal-blocked' })
  if (unfinished?.status === 'turn-limit') return waiting({ on: 'person', why: 'turn-limit' })
  if (task.executionState === 'stopped') return with_('running', { outcome: 'stopped' })
  // It ended its turn on a follow-up: the report that completes the set wakes it, so it waits rather than finished.
  const awaited = task.followUps?.flatMap((followUp) =>
    followUp.threadIds.filter((threadId) => !followUp.reported.includes(threadId)),
  )[0]
  if (awaited) return waiting({ on: 'thread', threadId: awaited })
  if (delivered) return with_('delivered')
  if (facts?.verified) return with_('verified')
  // Nothing has run yet: a thread whose first message has not been sent.
  if (!task.executionState) return with_('queued')
  return with_('running', { outcome: 'finished' })
}

/** How the chip reads: violet at work, amber on the person or a limit, red failed, green verified or delivered. */
export type LifecycleTone = 'running' | 'person' | 'quiet' | 'good' | 'bad'

/** One state chip, the same on every surface. `label` is an English catalog key with `{0}`-style places from `values`. */
export interface LifecycleChip {
  label: string
  values?: Record<string, string | number | Ordinal>
  tone: LifecycleTone
}

const PERSON_LABELS: Record<Extract<LifecycleWait, { on: 'person' }>['why'], string> = {
  approval: 'Approval needed',
  input: 'Waiting on you',
  'goal-paused': 'Goal paused',
  'goal-blocked': 'Goal needs input',
  'turn-limit': 'Goal turn limit reached',
}

/** A delivery under way, by its step. */
export const DELIVERY_STEP_LABELS: Record<DeliveryStep, string> = {
  merging: 'Delivering · merging main',
  regenerating: 'Delivering · regenerating files',
  checking: 'Delivering · running checks',
  ci: 'Delivering · waiting for CI',
  bisecting: 'Delivering · finding the failing branch',
  landing: 'Delivering · landing',
}

/** A hold's own words: its place in line for room, or the screen or app it waits for. */
function holdChip(hold: ThreadHold): LifecycleChip {
  // The same words and place in line as the thread's status row, so a queued thread reads alike everywhere.
  if (hold.kind === 'room')
    return hold.position
      ? {
          label: hold.next ? 'Next turn waits · {2}' : 'Waiting for room · {2}',
          values: { 2: ordinal(hold.position) },
          tone: 'quiet',
        }
      : { label: hold.next ? 'Next turn waits' : 'Waiting for room', tone: 'quiet' }
  if (hold.kind === 'command')
    return {
      label: 'Waiting for room · {2}',
      values: { 2: ordinal((hold.commands[0]?.ahead ?? 0) + 1) },
      tone: 'quiet',
    }
  if (hold.kind === 'app') return { label: 'Waiting for {0}', values: { 0: hold.app }, tone: 'quiet' }
  return { label: 'Waiting for the screen', tone: 'quiet' }
}

/** The chip a state shows, the same words and colour in list rows, the thread header, cards and on the phone. */
export function lifecycleChip(lifecycle: ThreadLifecycle): LifecycleChip {
  const wait = lifecycle.waiting
  switch (lifecycle.state) {
    case 'archived':
      return { label: 'Archived', tone: 'quiet' }
    case 'queued':
      return wait?.on === 'room' ? holdChip(wait.hold) : { label: 'Queued', tone: 'quiet' }
    case 'delivered': {
      const delivery = lifecycle.delivered
      if (delivery?.via === 'pull-request' && delivery.number)
        return { label: 'Delivered · PR #{0}', values: { 0: delivery.number }, tone: 'good' }
      if (delivery?.via === 'merged') return { label: 'Delivered · merged', tone: 'good' }
      if (delivery?.via === 'pushed') return { label: 'Delivered · pushed', tone: 'good' }
      return { label: 'Delivered', tone: 'good' }
    }
    case 'verified':
      return { label: 'Verified', tone: 'good' }
    case 'waiting':
      if (!wait) return { label: 'Waiting', tone: 'quiet' }
      if (wait.on === 'person') return { label: PERSON_LABELS[wait.why], tone: asksPerson(wait) ? 'person' : 'quiet' }
      if (wait.on === 'thread')
        return wait.title
          ? { label: 'Waiting on "{0}"', values: { 0: wait.title }, tone: 'quiet' }
          : { label: 'Waiting on another thread', tone: 'quiet' }
      if (wait.on === 'checks') return { label: 'Checks running · {0}', values: { 0: wait.commands }, tone: 'running' }
      if (wait.on === 'limit') return { label: 'Limit reached', tone: 'person' }
      if (wait.on === 'delivery')
        return wait.position === 1 && wait.step
          ? { label: DELIVERY_STEP_LABELS[wait.step], tone: 'running' }
          : { label: 'In line to deliver · {2}', values: { 2: ordinal(wait.position) }, tone: 'quiet' }
      return holdChip(wait.hold)
    case 'running':
      if (lifecycle.outcome === 'failed') return { label: 'Failed', tone: 'bad' }
      if (lifecycle.outcome === 'stopped') return { label: 'Stopped', tone: 'quiet' }
      if (lifecycle.outcome === 'finished') return { label: 'Finished', tone: 'quiet' }
      return lifecycle.goal === 'verifying'
        ? { label: 'Verifying', tone: 'running' }
        : { label: 'Running', tone: 'running' }
  }
}

/** Where work landed without a pull request, in words: "Landed on main as abc1234"; null for anything else. */
export function landedLine(
  delivery: LifecycleDelivery | undefined,
): { label: string; values: Record<string, string> } | null {
  if (delivery?.via !== 'merged' || delivery.url || !delivery.commit || !delivery.branch) return null
  return { label: 'Landed on {0} as {1}', values: { 0: delivery.branch, 1: delivery.commit.slice(0, 7) } }
}

/** The three steps of the header's progress line. */
export const PROGRESS_STEPS = ['running', 'verified', 'delivered'] as const
export type ProgressStep = (typeof PROGRESS_STEPS)[number]

/** The step of the progress line a state stands on; null for a thread nothing was sent to, or archived. */
export function progressStep(lifecycle: ThreadLifecycle): ProgressStep | null {
  if (lifecycle.state === 'archived') return lifecycle.delivered ? 'delivered' : null
  if (lifecycle.state === 'queued' && !lifecycle.waiting) return null
  if (lifecycle.state === 'delivered') return 'delivered'
  if (lifecycle.state === 'verified' || lifecycle.waiting?.on === 'delivery') return 'verified'
  return 'running'
}

/** The one next action a thread's header offers, the same on the desktop and the phone. */
export type NextAction = 'answer' | 'reply' | 'continue' | 'resume' | 'review' | 'deliver' | 'open-pr' | 'archive'

const PERSON_NEXT: Record<Extract<LifecycleWait, { on: 'person' }>['why'], NextAction> = {
  approval: 'answer',
  input: 'answer',
  // A blocked goal waits on an answer or an outside change: a message to the thread says it and resumes the goal.
  'goal-blocked': 'reply',
  'turn-limit': 'continue',
  'goal-paused': 'resume',
}

/**
 * What the person does next: answer an approval or question the thread asks, reply to a blocked goal, continue a goal
 * at its turn limit, resume one they paused, deliver committed work its base branch does not hold yet,
 * review a finished change, open the pull request it delivered to, or archive work that landed. Null while it works,
 * waits in the line to deliver or waits on something else. `hasChanges` says whether the thread has work of its own to
 * review or deliver.
 */
export function nextAction(lifecycle: ThreadLifecycle, hasChanges: boolean): NextAction | null {
  if (lifecycle.waiting?.on === 'person') return PERSON_NEXT[lifecycle.waiting.why]
  if (lifecycle.waiting?.on === 'delivery') return null
  const openPullRequest = lifecycle.delivered?.via === 'pull-request' && !!lifecycle.delivered.url
  const resting =
    lifecycle.state === 'verified' ||
    lifecycle.state === 'delivered' ||
    (lifecycle.state === 'running' && !!lifecycle.outcome && lifecycle.outcome !== 'failed')
  // Pushed to its own branch is not delivered: Deliver takes it along the project's deliver mode.
  if (resting && lifecycle.undelivered && !openPullRequest) return 'deliver'
  if (lifecycle.state === 'delivered') return openPullRequest ? 'open-pr' : 'archive'
  if (!hasChanges) return null
  if (lifecycle.state === 'verified') return 'deliver'
  if (lifecycle.state === 'running' && lifecycle.outcome === 'finished') return 'review'
  return null
}

/** The next action's button words. */
export const NEXT_ACTION_LABELS: Record<NextAction, string> = {
  answer: 'Answer',
  reply: 'Reply',
  continue: 'Continue',
  resume: 'Resume goal',
  review: 'Review changes',
  deliver: 'Deliver',
  'open-pr': 'Open PR',
  archive: 'Archive',
}

/** The board's columns, in the order work moves through them; archived threads are not on it. */
export const BOARD_COLUMNS = ['queued', 'running', 'waiting', 'verified', 'delivered'] as const
export type BoardColumn = (typeof BOARD_COLUMNS)[number]
export const BOARD_LABELS: Record<BoardColumn, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting: 'Waiting',
  verified: 'Verified',
  delivered: 'Delivered',
}

/**
 * Threads grouped by lifecycle state for the board, each column in the order given; empty columns are left out.
 * Each thread's state is recomputed from its live parts with the facts its host observed.
 */
export function boardColumns<
  T extends LifecycleTask & { goalState?: LifecycleGoal | null; lifecycle?: ThreadLifecycle },
>(tasks: readonly T[]): { key: BoardColumn; tasks: T[] }[] {
  const columns = new Map<BoardColumn, T[]>(BOARD_COLUMNS.map((key) => [key, []]))
  for (const task of tasks) {
    const state = threadLifecycle(task, task.goalState, task.lifecycle).state
    if (state !== 'archived') columns.get(state)!.push(task)
  }
  return BOARD_COLUMNS.flatMap((key) => (columns.get(key)!.length ? [{ key, tasks: columns.get(key)! }] : []))
}
