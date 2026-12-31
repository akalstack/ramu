import { PAUSED_REASONS, waitReason } from '../resources'
import type { ChatGoal, GoalWait } from '../types/goal'
import type { Task, ThreadHold } from '../types/workspace'
import type { Ordinal } from '../i18n'
import { goalHold, goalWait, goalWaitWords } from './goalHold'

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
  /** Its messages are held until someone resumes them; `stopped` when the person's Stop holds them. */
  | { on: 'person'; why: 'queue-paused'; stopped?: true }
  /** Another thread, by its id here; `goal` when a goal waits for it. */
  | { on: 'thread'; threadId: string; title?: string; goal?: GoalWait }
  /**
   * Commands the agent said it waits on (tests, a build); it continues by itself when they end. With no commands, the
   * checks of its pull request (`pullRequest`, its number) still run. `goal` is what a goal waits for: also a time, which
   * an app that does not know it reads as checks.
   */
  | { on: 'checks'; commands: number; names?: string[]; pullRequest?: number; goal?: GoalWait }
  /** Its turn on the host: room to run, the screen, or an app, with its place in line. */
  | { on: 'room'; hold: ThreadHold }
  /** A pause of its chat holds it until Resume. */
  | { on: 'paused' }
  /** Every provider is at its usage limit; Ramu continues by itself at `until` when known, unless `why` says otherwise. */
  | { on: 'limit'; until?: number; why?: Task['waitingWhy'] }

/**
 * Whether a wait asks something of the person: a question, an approval or the turn limit's decision. A goal that is
 * paused or blocked with no open question has nothing to answer: it offers Resume, and nothing counts it as needing
 * them.
 */
export const asksPerson = (wait: LifecycleWait | undefined | null): boolean =>
  wait?.on === 'person' && !['goal-paused', 'goal-blocked', 'queue-paused'].includes(wait.why)

/** What a thread's state looks like on every surface of the desktop and the phone. */
export type ThreadUiState = 'queued' | 'running' | 'waiting' | 'needs-you' | 'blocked' | 'paused' | 'done' | 'failed'

/**
 * The one reading of a lifecycle that rows, chips, groups, cards and Needs you are drawn from. Only `needs-you` counts
 * as needing the person.
 */
export function threadUiState(lifecycle: ThreadLifecycle): ThreadUiState {
  const wait = lifecycle.waiting
  if (lifecycle.state === 'queued') return 'queued'
  if (lifecycle.state === 'waiting' && wait) {
    if (asksPerson(wait)) return 'needs-you'
    if (wait.on === 'person') return wait.why === 'goal-blocked' ? 'blocked' : 'paused'
    if (wait.on === 'paused') return 'paused'
    // Its own commands run here, so it is at work; checks elsewhere are only waited for.
    return wait.on === 'checks' && wait.commands ? 'running' : 'waiting'
  }
  if (lifecycle.state === 'running') {
    if (!lifecycle.outcome) return 'running'
    return lifecycle.outcome === 'failed' ? 'failed' : 'done'
  }
  return 'done'
}

/** How a run that no longer works ended. */
export type LifecycleOutcome = 'finished' | 'failed' | 'stopped'

/** What the thread delivered, with where to see it. */
export interface LifecycleDelivery {
  via: 'pull-request' | 'merged' | 'pushed'
  /** The pull request's page, for a pull request. */
  url?: string
  number?: number
  /** The delivered commit, short, for pushed work. */
  commit?: string
  /** The base branch pushed work reached (a push of the thread's own branch is not delivered). */
  branch?: string
}

/** Committed work no pull request covers: the branch of one repository holds commits its base on the remote lacks. */
export interface LifecycleAhead {
  repoId: string
  commits: number
  /** The merged pull request these commits came after, when the branch had one. */
  afterMerged?: number
}

export interface ThreadLifecycle {
  state: LifecycleState
  /** Set while `state` is `waiting`, and on `queued` when a hold says why it has not started. */
  waiting?: LifecycleWait
  /** Set on `running` once the run stopped working. */
  outcome?: LifecycleOutcome
  /** Set on `running` while it works toward a goal. `verifying` comes only from hosts that ran goal checks. */
  goal?: 'active' | 'verifying'
  /**
   * Facts the host observed, kept whatever the state, so a client that recomputes the state from fresher live parts
   * keeps them: that Ramu saw its checks pass after the last change, and what was delivered. `checks` is always empty:
   * which checks ran is not kept, and the list stays for devices that still read it.
   */
  verified?: { checks: string[] }
  delivered?: LifecycleDelivery
  ahead?: LifecycleAhead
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
  | 'waitsOn'
  | 'waitingOn'
  | 'doneAt'
  | 'queueHeld'
  | 'queueStopped'
  | 'paused'
> &
  Partial<Pick<Task, 'turnPaused' | 'waitingWhy'>>

/** The part of a goal that decides the state and says why; a `ChatGoal` and a list summary both fit. */
export type LifecycleGoal = Pick<ChatGoal, 'status' | 'pausedBy'> &
  Partial<Pick<ChatGoal, 'closed' | 'reason' | 'waiting'>>

/** What only the host can observe: the checks it saw pass after the last change, and work pushed to the remote. */
export type LifecycleFacts = Pick<ThreadLifecycle, 'verified' | 'delivered' | 'ahead'>

/**
 * Whether a thread is done, marked so or with its work delivered: it reads as waiting on none of the threads it started
 * or asked, whatever they still do, since they show their own state on their own rows.
 */
export const waitsForNoThread = (task: { doneAt?: number | null }, delivered: unknown): boolean =>
  !!task.doneAt || !!delivered

/** An open or merged pull request delivers the work; a closed one does not. */
function pullRequestDelivery(pr: LifecycleTask['pullRequest']): LifecycleDelivery | undefined {
  if (!pr || pr.state === 'closed') return undefined
  return { via: pr.state === 'merged' ? 'merged' : 'pull-request', url: pr.url, number: pr.number }
}

/**
 * Whether the thread stands still on its hold. While its agent runs, only once nothing else in the turn does: a command
 * in line beside one that runs, or beside a helper at work, holds nothing up. The host records when a turn stands
 * still; one from before it did is read by the helpers at work.
 */
function standsOnHold(task: LifecycleTask): boolean {
  const { hold, helperSummary: helpers } = task
  if (!hold) return false
  if (task.status === 'running') {
    if (hold.kind === 'room' && !hold.paused) return false
    if (task.turnPaused !== undefined) return task.turnPaused?.why === 'room'
  }
  if (hold.kind !== 'command' || !helpers) return true
  return helpers.active <= Math.min(helpers.commands ?? 0, hold.commands.length)
}

/** A goal's own wait as a thread's. */
const heldWait = (goal: GoalWait): LifecycleWait =>
  goal.on === 'thread'
    ? { on: 'thread', threadId: goal.threadId ?? '', ...(goal.title ? { title: goal.title } : {}), goal }
    : {
        on: 'checks',
        commands: goal.on === 'command' ? (goal.count ?? 1) : 0,
        ...(goal.pullRequest ? { pullRequest: goal.pullRequest } : {}),
        goal,
      }

/** The number of an open pull request of the thread's own whose checks still run. */
function pendingPullRequest(pr: LifecycleTask['pullRequest']): number | undefined {
  if (!pr) return undefined
  return [pr, ...(pr.others ?? [])].find(
    (one) => one.state === 'open' && one.role !== 'reviewer' && one.checks === 'pending',
  )?.number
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
  const ahead = facts?.ahead
  // An open pull request covers the commits, and so does a merge read after they were counted.
  const covered =
    delivered?.via === 'pull-request' || (delivered?.via === 'merged' && delivered.number !== ahead?.afterMerged)
  const known: LifecycleFacts = {
    ...(facts?.verified ? { verified: facts.verified } : {}),
    ...(delivered ? { delivered } : {}),
    ...(ahead && !covered ? { ahead } : {}),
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
  const held = goalWait(unfinished)
  const limit = () =>
    waiting({
      on: 'limit',
      ...(task.waitingUntil ? { until: task.waitingUntil } : {}),
      ...(task.waitingWhy ? { why: task.waitingWhy } : {}),
    })
  if (task.inputSummary?.count)
    return waiting({
      on: 'person',
      why: task.inputSummary.approvals ? 'approval' : 'input',
      requests: task.inputSummary.count,
    })
  // Done wins over whatever held or waited before it was marked, such as a place in line or a thread it starts after,
  // and over how its last run ended. Only work really going on still shows.
  if (task.doneAt && task.status !== 'running' && !task.helperSummary?.active)
    return delivered
      ? with_('delivered')
      : facts?.verified
        ? with_('verified')
        : with_('running', { outcome: 'finished' })
  // A pause says so unless it has nothing left to hold: the work landed, or it failed. What is still at work, such as
  // a message the person wrote in it, shows as work.
  if (
    task.paused &&
    task.status !== 'running' &&
    task.status !== 'failed' &&
    !task.helperSummary?.active &&
    delivered?.via !== 'merged' &&
    delivered?.via !== 'pushed'
  )
    return waiting({ on: 'paused' })
  // Held messages: nothing runs or takes a turn or room until someone resumes them, whatever else it was waiting on.
  if (task.queueHeld && task.status !== 'running' && task.status !== 'failed' && !task.helperSummary?.active)
    return waiting({ on: 'person', why: 'queue-paused', ...(task.queueStopped ? { stopped: true } : {}) })
  // Waiting its turn says more than working, and a start held for room is not finished or stopped.
  if (task.hold && standsOnHold(task))
    return task.hold.kind === 'room' && !task.hold.next && !task.hold.paused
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
        ...(held ? { goal: held } : {}),
      })
    return unfinished?.status === 'active' ? with_('running', { goal: 'active' }) : with_('running')
  }
  if (task.status === 'needs-input') return waiting({ on: 'person', why: 'input' })
  // Held until another thread is delivered: a start parked after it, or a message that waits for it.
  if (task.waitsOn)
    return waiting({
      on: 'thread',
      threadId: task.waitsOn.threadId,
      ...(task.waitsOn.title ? { title: task.waitsOn.title } : {}),
    })
  if (task.waitingUntil || limitHold) return limit()
  if (task.status === 'failed') return with_('running', { outcome: 'failed' })
  // A goal its agent left waiting goes on by itself, whatever it waits for.
  if (held && task.executionState !== 'stopped') return waiting(heldWait(held))
  // A goal at rest while its pull request's checks run has nothing for the person to do, whatever it recorded.
  const checking =
    (unfinished?.status === 'active' || unfinished?.status === 'blocked') && task.executionState !== 'stopped'
      ? pendingPullRequest(task.pullRequest)
      : undefined
  if (checking !== undefined) return waiting({ on: 'checks', commands: 0, pullRequest: checking })
  if (unfinished?.status === 'active') return with_('running', { goal: 'active' })
  if (unfinished?.status === 'paused') return waiting({ on: 'person', why: 'goal-paused' })
  if (unfinished?.status === 'blocked') return waiting({ on: 'person', why: 'goal-blocked' })
  if (unfinished?.status === 'turn-limit') return waiting({ on: 'person', why: 'turn-limit' })
  if (task.executionState === 'stopped') return with_('running', { outcome: 'stopped' })
  // It ended its turn while threads it started or asked still go: their reports wake it, so it waits.
  const awaited = waitsForNoThread(task, delivered)
    ? undefined
    : task.waitingOn?.find((thread) => thread.state !== 'finished' && thread.state !== 'stopped')
  if (awaited) return waiting({ on: 'thread', threadId: awaited.threadId, title: awaited.title })
  if (delivered) return with_('delivered')
  if (facts?.verified) return with_('verified')
  // Nothing has run yet: a thread whose first message has not been sent.
  if (!task.executionState) return with_('queued')
  return with_('running', { outcome: 'finished' })
}

/** How the chip reads: violet at work, amber on the person, grey while it waits, red failed, green verified or delivered. */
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
  'goal-paused': 'Paused',
  'goal-blocked': 'Blocked',
  'turn-limit': 'Goal turn limit reached',
  'queue-paused': 'Messages paused',
}

/** A hold's own words: what the host is short of, or the screen or app it waits for. */
function holdChip(hold: ThreadHold): LifecycleChip {
  // The same words as the thread's status row, so a queued thread reads alike everywhere.
  if (hold.kind === 'room' && hold.paused) return { label: PAUSED_REASONS[hold.paused.why], tone: 'quiet' }
  if (hold.kind === 'room' && hold.next) return { label: 'Next turn waits', tone: 'quiet' }
  if (hold.kind === 'room' || hold.kind === 'command') {
    const { text, values } = waitReason({ ...hold, why: hold.why ?? 'agents' })
    return { label: text, values, tone: 'quiet' }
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
      if (wait.on === 'person') {
        const label =
          wait.why === 'queue-paused' && wait.stopped
            ? 'Messages paused: you stopped this thread'
            : PERSON_LABELS[wait.why]
        // Blocked is amber too: it needs nothing answered, but stays put until the person writes or resumes it.
        return { label, tone: asksPerson(wait) || wait.why === 'goal-blocked' ? 'person' : 'quiet' }
      }
      if ('goal' in wait && wait.goal)
        return { ...goalWaitWords(wait.goal), tone: wait.on === 'checks' && wait.commands ? 'running' : 'quiet' }
      if (wait.on === 'thread')
        return wait.title
          ? { label: 'Waiting on "{0}"', values: { 0: wait.title }, tone: 'quiet' }
          : { label: 'Waiting on another thread', tone: 'quiet' }
      if (wait.on === 'checks')
        return wait.commands
          ? { label: 'Checks running · {0}', values: { 0: wait.commands }, tone: 'running' }
          : { label: 'Waiting for checks', tone: 'quiet' }
      if (wait.on === 'limit')
        return { label: wait.why === 'network' ? 'Connection lost' : 'Limit reached', tone: 'quiet' }
      if (wait.on === 'paused') return { label: 'Paused', tone: 'quiet' }
      return holdChip(wait.hold)
    case 'running':
      if (lifecycle.outcome === 'failed') return { label: 'Failed', tone: 'bad' }
      if (lifecycle.outcome === 'stopped') return { label: 'Stopped', tone: 'quiet' }
      if (lifecycle.outcome === 'finished') return { label: 'Finished', tone: 'quiet' }
      return { label: 'Running', tone: 'running' }
  }
}

/** The three steps of the header's progress line. */
export const PROGRESS_STEPS = ['running', 'verified', 'delivered'] as const
export type ProgressStep = (typeof PROGRESS_STEPS)[number]

/** The step of the progress line a state stands on; null for a thread nothing was sent to, or archived. */
export function progressStep(lifecycle: ThreadLifecycle): ProgressStep | null {
  if (lifecycle.state === 'archived') return lifecycle.delivered ? 'delivered' : null
  if (lifecycle.state === 'queued' && !lifecycle.waiting) return null
  if (lifecycle.state === 'delivered') return 'delivered'
  if (lifecycle.state === 'verified') return 'verified'
  return 'running'
}

/** The one next action a thread's header offers, the same on the desktop and the phone. */
export type NextAction =
  'answer' | 'continue' | 'resume' | 'resume-queue' | 'review' | 'create-pr' | 'open-pr' | 'archive'

const PERSON_NEXT: Record<Extract<LifecycleWait, { on: 'person' }>['why'], NextAction> = {
  approval: 'answer',
  input: 'answer',
  // A blocked goal has nothing to answer: Resume tries again, and a message can say what changed.
  'goal-blocked': 'resume',
  'turn-limit': 'continue',
  'goal-paused': 'resume',
  // Sends the held messages; a goal paused by the same Stop keeps its own Resume.
  'queue-paused': 'resume-queue',
}

/**
 * What the person does next: answer an approval or question the thread asks, continue a goal at its turn limit,
 * resume one that is paused or blocked, open a pull request for committed work that has none, review a finished
 * change, open the pull request it delivered to, or archive work that was delivered. Null while it works or waits on something else. `hasChanges` says whether the
 * thread has work of its own to review.
 */
export function nextAction(lifecycle: ThreadLifecycle, hasChanges: boolean): NextAction | null {
  if (lifecycle.waiting?.on === 'person') return PERSON_NEXT[lifecycle.waiting.why]
  const resting =
    lifecycle.state === 'verified' ||
    lifecycle.state === 'delivered' ||
    (lifecycle.state === 'running' && !!lifecycle.outcome && lifecycle.outcome !== 'failed')
  if (resting && lifecycle.ahead) return 'create-pr'
  if (lifecycle.state === 'delivered')
    return lifecycle.delivered?.via === 'pull-request' && lifecycle.delivered.url ? 'open-pr' : 'archive'
  if (!hasChanges) return null
  if (lifecycle.state === 'verified' || (lifecycle.state === 'running' && lifecycle.outcome === 'finished'))
    return 'review'
  return null
}

/** The next action's button words. */
/** The repository a thread's next step opens a pull request for; null when that is not its next step. */
export function pullRequestRepo(lifecycle: ThreadLifecycle): string | null {
  return nextAction(lifecycle, false) === 'create-pr' ? lifecycle.ahead!.repoId : null
}

export const NEXT_ACTION_LABELS: Record<NextAction, string> = {
  answer: 'Answer',
  continue: 'Continue',
  resume: 'Resume goal',
  'resume-queue': 'Resume messages',
  review: 'Review changes',
  'create-pr': 'Create pull request',
  'open-pr': 'Open PR',
  archive: 'Archive',
}

/** Whether the thread's goal stands paused or blocked with nothing to answer, so its row offers Resume. */
export const goalResumable = (lifecycle: ThreadLifecycle): boolean => {
  const state = threadUiState(lifecycle)
  return state === 'blocked' || state === 'paused'
}
