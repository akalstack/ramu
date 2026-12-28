// What is true of a thread now, for the one strip above its message box on the desktop and the phone: which states
// count, the one that comes first, and what each says. What happened stays in the transcript.
import type { ConflictWorker } from '../pullRequestConflicts'
import type { Ordinal } from '../i18n'
import type { NeedsYouReason } from '../needsYouReasons'
import { reasonLine } from '../needsYouReasons'
import { creationWords } from '../pullRequestCreation'
import {
  PULL_REQUEST_BADGE,
  pullRequestChecksChip,
  taskPullRequestState,
  type PullRequestStateIcon,
} from '../pullRequestState'
import type { PullRequestTone } from '../pullRequests'
import type { ChatGoal, PullRequestCreation, Task, TaskPullRequest } from '../types'
import { isInAppChat } from './conversations'
import { MERGE_HOLD_REASONS } from '../mergeWait'
import { goalReasons, goalRowStatus, goalWait, isLimitHold } from './goalHold'
import { lifecycleChip, pullRequestRepo, threadLifecycle } from './threadLifecycle'
import { holdStatus, roomAction, type RoomAction } from './threadStatus'

/** How pressing a state is, most pressing first: the strip shows the first one and counts the rest. */
const STATE_TIERS = ['person', 'failed', 'ready', 'progress', 'finished'] as const
type StateTier = (typeof STATE_TIERS)[number]

type Kinds =
  /** A pause holds it; `chat` when it is the chat that was paused, which is where Resume is. */
  | { kind: 'paused'; chat: boolean }
  /** Something the thread needs from the person, or the failure it stopped on. */
  | { kind: 'reason'; reason: NeedsYouReason }
  /** The thread waits at a usage limit. */
  | { kind: 'limit' }
  /** Threads it started wait at a usage limit, counted in one row. */
  | { kind: 'threads-at-limit' }
  | { kind: 'creation'; creation: PullRequestCreation }
  /** `resolver` is another thread at work on its conflicts. */
  | { kind: 'pull-request'; pullRequest: TaskPullRequest; resolver?: ConflictWorker }
  /** Its messages wait until someone resumes them. */
  | { kind: 'queue-paused'; stopped: boolean }
  /** A goal that stands still until the person resumes it, or waits for something that ends by itself. */
  | { kind: 'goal'; goal: ChatGoal }
  | { kind: 'ready'; repoId: string; commits: number; verified: boolean }
  /** It waits its turn on the host, to start, to continue or for its heavy commands. */
  | { kind: 'room'; hold: NonNullable<Task['hold']>; action: RoomAction }
  | { kind: 'after-thread'; threadId: string; title?: string }
  | { kind: 'pushed'; commit?: string; branch?: string }
  | { kind: 'done'; at: number; held: number }

export type ThreadState = Kinds & {
  key: string
  tier: StateTier
  /**
   * Set on a state that is over: it goes once this has been seen or closed. A state that still asks for something or
   * goes on has none, so nothing takes it away while it is true.
   */
  seenKey?: string
}

/** What a thread's states are read from, all of it already on the device. */
export interface ThreadStateFacts {
  task: Task
  goal: ChatGoal | null
  /** What it needs from the person, most urgent first, without what a card on screen already says. */
  reasons?: readonly NeedsYouReason[]
  /** The newest pull request asked for from this thread. */
  creation?: PullRequestCreation | null
  atLimit?: boolean
  threadsAtLimit?: boolean
  /** Messages held in its paused queue; null while the queue runs. */
  pausedQueue?: { count: number; stopped: boolean } | null
  queued?: number
  /** The agent works, or a message just sent is on its way to it. */
  busy?: boolean
  /** Its goal is blocked only on the threads it started, which report by themselves. */
  goalWaitsOnThreads?: boolean
  /** A helper's own conversation: only what holds it is said, not what belongs to its thread. */
  helper?: boolean
  /** The device may only look, so nothing that only offers an action is shown. */
  readOnly?: boolean
}

const samePullRequest = (reason: NeedsYouReason, pr: TaskPullRequest) =>
  reason.kind === 'pull-request' && reason.pullRequest.url === pr.url

/** Something on it has to be put right. A check the service only cancelled has not failed. */
const isBroken = (pr: Pick<TaskPullRequest, 'stage' | 'checksCancelled'>) =>
  pr.stage === 'conflicts' || pr.stage === 'changes-requested' || (pr.stage === 'checks-failing' && !pr.checksCancelled)

function pullRequestTier(pr: TaskPullRequest): StateTier {
  if (pr.state !== 'open') return 'finished'
  if (pr.role === 'reviewer') return pr.reviewStage === 'updated-since-review' ? 'ready' : 'progress'
  if (pr.onHold) return pr.onHold.worker ? 'progress' : 'failed'
  if (isBroken(pr) || pr.merging === 'refused') return 'failed'
  if (pr.merging) return 'progress'
  if (pr.stage === 'ready' || pr.stage === 'replies-ready') return 'ready'
  return pr.stage === 'review-required' && pr.waiting?.approvals === 0 && pr.waiting.conversations > 0
    ? 'ready'
    : 'progress'
}

/**
 * The thread's states, the one that matters most first: what needs the person, what failed or is stuck, what is ready to
 * act on, what goes on, then what is finished. Each is listed once.
 */
export function threadStates(facts: ThreadStateFacts, seen: (key: string) => boolean = () => false): ThreadState[] {
  const { task, reasons = [], creation, pausedQueue } = facts
  if (task.status === 'archived') return []
  const goal = facts.goal && !facts.goal.closed && facts.goal.status !== 'completed' && !task.doneAt ? facts.goal : null
  const pr = facts.helper ? undefined : task.pullRequest
  const states: ThreadState[] = reasons.map((reason, index) => ({
    kind: 'reason',
    reason,
    key:
      reason.kind === 'request'
        ? `request:${reason.request?.requestId ?? index}`
        : reason.kind === 'reminder'
          ? `reminder:${reason.notice.id}`
          : reason.kind,
    tier: reason.kind === 'failure' ? 'failed' : 'person',
  }))

  // The pause comes before the rest: it is why nothing else of the thread moves.
  if (task.paused && !task.doneAt)
    states.unshift({ kind: 'paused', chat: isInAppChat(task), key: 'paused', tier: 'person' })

  if (facts.atLimit && !task.doneAt) states.push({ kind: 'limit', key: 'limit', tier: 'failed' })
  if (facts.threadsAtLimit) states.push({ kind: 'threads-at-limit', key: 'threads-at-limit', tier: 'failed' })

  const linked = !!creation?.url && [pr, ...(pr?.others ?? [])].some((entry) => entry?.url === creation.url)
  const creating =
    creation &&
    !facts.readOnly &&
    !facts.helper &&
    (creation.state !== 'done' ||
      // Once the thread is linked to it, the pull request says the rest, unless something about it was refused.
      ((!linked || !!creation.setupError) && !facts.busy && task.lastActiveAt <= creation.startedAt))
      ? creation
      : null
  if (creating)
    states.push({
      kind: 'creation',
      creation: creating,
      key: 'creation',
      tier: creating.state === 'failed' ? 'failed' : creating.state === 'running' ? 'progress' : 'finished',
      ...(creating.state === 'done' ? { seenKey: `created:${creating.id}` } : {}),
    })

  if (pr && !reasons.some((reason) => samePullRequest(reason, pr))) {
    const tier = pullRequestTier(pr)
    states.push({
      kind: 'pull-request',
      pullRequest: pr,
      ...(pr.resolving && pr.resolving.taskId !== task.id ? { resolver: pr.resolving } : {}),
      key: 'pull-request',
      tier,
      ...(tier === 'finished' ? { seenKey: `pull-request:${pr.url}:${pr.state}` } : {}),
    })
  }

  if (pausedQueue?.count && !task.doneAt)
    states.push({ kind: 'queue-paused', stopped: pausedQueue.stopped, key: 'queue-paused', tier: 'failed' })

  // The limit's own row stands for the goal it holds, and the turn limit is a reason that needs the person. A goal at
  // rest while the checks of its pull request run has nothing for the person to do.
  const goalStuck =
    goal &&
    (goal.status === 'paused'
      ? !isLimitHold(goal) || !facts.atLimit
      : goal.status === 'blocked' && !facts.busy && !facts.goalWaitsOnThreads && pr?.checks !== 'pending')
  if (goalStuck) states.push({ kind: 'goal', goal, key: 'goal', tier: 'failed' })
  // A waiting goal goes on by itself. The pull request's own row already says that its checks run.
  const wait = facts.busy ? null : goalWait(goal)
  if (goal && wait && !(wait.on === 'checks' && states.some((state) => state.kind === 'pull-request')))
    states.push({ kind: 'goal', goal, key: 'goal', tier: 'progress' })

  const lifecycle = threadLifecycle(task, goal, task.lifecycle)
  if (facts.helper) return ranked(states, seen)

  const readyRepo = facts.readOnly || facts.busy || creating ? null : pullRequestRepo(lifecycle)
  if (readyRepo)
    states.push({
      kind: 'ready',
      repoId: readyRepo,
      commits: lifecycle.ahead?.commits ?? 0,
      verified: !!lifecycle.verified,
      key: 'ready',
      tier: 'ready',
    })

  const action = roomAction(task)
  if (action && task.hold && !task.doneAt)
    states.push({ kind: 'room', hold: task.hold, action, key: 'room', tier: 'progress' })
  if (task.waitsOn && !task.doneAt)
    states.push({
      kind: 'after-thread',
      threadId: task.waitsOn.threadId,
      ...(task.waitsOn.title ? { title: task.waitsOn.title } : {}),
      key: 'after-thread',
      tier: 'progress',
    })

  const delivered =
    lifecycle.state === 'delivered' && lifecycle.delivered?.via === 'pushed' ? lifecycle.delivered : null
  if (delivered && !facts.busy)
    states.push({
      kind: 'pushed',
      ...(delivered.commit ? { commit: delivered.commit } : {}),
      ...(delivered.branch ? { branch: delivered.branch } : {}),
      key: 'pushed',
      tier: 'finished',
      seenKey: `pushed:${delivered.commit ?? delivered.branch ?? ''}`,
    })
  if (task.doneAt && !facts.busy && !facts.readOnly) {
    const held = facts.queued ?? 0
    states.push({
      kind: 'done',
      at: task.doneAt,
      held,
      key: 'done',
      tier: 'finished',
      // Messages it still holds go nowhere until it is reopened, so it keeps saying so.
      ...(held ? {} : { seenKey: `done:${task.doneAt}` }),
    })
  }
  return ranked(states, seen)
}

function ranked(states: ThreadState[], seen: (key: string) => boolean): ThreadState[] {
  const rank = (state: ThreadState) => STATE_TIERS.indexOf(state.tier)
  return states.filter((state) => !state.seenKey || !seen(state.seenKey)).sort((a, b) => rank(a) - rank(b))
}

type Translate = (text: string, values?: Record<string, string | number | Ordinal>) => string

/** The mark, word and colour of a thread's pull request, with a merge that is under way or was given up on. */
export function threadPullRequestMark(pr: TaskPullRequest): {
  label: string
  values?: Record<string, string | number>
  icon: PullRequestStateIcon
  tone: PullRequestTone
} {
  const own = taskPullRequestState(pr)
  if (pr.state === 'open' && pr.onHold) return { label: 'Merge on hold', icon: 'blocked', tone: 'warn' }
  if (pr.state !== 'open' || !pr.merging || isBroken(pr)) return own
  if (pr.merging === 'refused') return { label: 'Not merged', icon: 'failed', tone: 'bad' }
  const { label, icon } = PULL_REQUEST_BADGE[pr.merging === 'queued' ? 'queued' : 'auto-merge']
  return { label, icon, tone: 'muted' }
}

/**
 * What a state says on its one line: the words that always show, then what may be cut short. Neither holds a clock, so
 * the strip can be read out when it changes and not each minute. Room and limits add their time where they are drawn.
 */
export function threadStateWords(state: ThreadState, t: Translate): { title: string; detail: string } {
  switch (state.kind) {
    case 'paused':
      return {
        title: t('Paused'),
        detail: t(state.chat ? 'Reports wait until you resume' : 'Writing here still runs this thread'),
      }
    case 'reason':
      return { title: reasonLine(state.reason, t), detail: '' }
    case 'limit':
      return { title: t('Limit reached'), detail: t('new messages are queued') }
    case 'threads-at-limit':
      return { title: t('Threads waiting at a usage limit'), detail: '' }
    case 'creation': {
      const words = creationWords(state.creation)
      const said = state.creation.error ?? state.creation.setupError
      return { title: t(words.title, words.values), detail: said?.split('\n')[0] ?? (words.note ? t(words.note) : '') }
    }
    case 'pull-request': {
      const pr = state.pullRequest
      const mark = threadPullRequestMark(pr)
      const others = pr.otherCount ?? 0
      const checks = pr.merging ? pullRequestChecksChip(pr) : null
      return {
        title: `#${pr.number} · ${t(mark.label, mark.values)}`,
        detail: [
          state.resolver
            ? t('Resolving in {0}', { 0: state.resolver.title })
            : pr.resolving
              ? t('Resolving conflicts')
              : pr.onHold
                ? [
                    t(MERGE_HOLD_REASONS[pr.onHold.reason]),
                    pr.onHold.worker ? t('{0} is fixing it', { 0: pr.onHold.worker.title }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : '',
          others ? t('{0} pull requests', { 0: others + 1 }) : '',
          checks && checks.label !== mark.label ? t(checks.label) : '',
          pr.title,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'queue-paused':
      return {
        title: t(state.stopped ? 'Messages paused: you stopped this thread' : 'Messages paused'),
        detail: '',
      }
    case 'goal': {
      const { label, values } = goalRowStatus(state.goal)
      return {
        title: `${t('Goal')} · ${t(label, values)}`,
        detail: goalReasons(state.goal)[0]?.split('\n')[0] || state.goal.objective,
      }
    }
    case 'ready':
      return {
        title: t('Ready for a pull request'),
        detail: [
          t(state.commits === 1 ? '{0} commit' : '{0} commits', { 0: state.commits }),
          state.verified ? t('Checks passed') : '',
        ]
          .filter(Boolean)
          .join(' · '),
      }
    case 'room': {
      const { short, values } = holdStatus(state.hold)
      return { title: t(short, values), detail: '' }
    }
    case 'after-thread':
      return {
        title: state.title ? t('Waiting on "{0}"', { 0: state.title }) : t('Waiting on another thread'),
        detail: '',
      }
    case 'pushed':
      return {
        title: t(lifecycleChip({ state: 'delivered', delivered: { via: 'pushed' } }).label),
        detail: [state.branch, state.commit].filter(Boolean).join(' · '),
      }
    case 'done':
      return {
        title: t('Done'),
        detail: state.held
          ? t(state.held === 1 ? '1 queued message held' : '{count} queued messages held', { count: state.held })
          : '',
      }
  }
}

/** The finished states a person has seen or closed, newest last; bounded, since old ones are never asked for again. */
export const withSeenStates = (seen: readonly string[], keys: readonly string[], limit = 300): string[] =>
  [...seen.filter((key) => !keys.includes(key)), ...keys].slice(-limit)

/** What of the states shown now is over, to mark as seen when the person moves on. */
export const finishedStateKeys = (states: readonly ThreadState[]): string[] =>
  states.flatMap(({ seenKey }) => (seenKey ? [seenKey] : []))
