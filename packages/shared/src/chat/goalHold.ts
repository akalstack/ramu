import type { ChatGoal, GoalPausedBy, GoalWait } from '../types'

/**
 * A goal held back from continuing, and by whom. `paused` with `pausedBy: 'provider-limit'` is a provider's usage limit
 * (it resumes by itself at the reset, and is never a stall or a failure); any other paused goal is the user's, and never
 * resumes by itself.
 */
export function goalHold(goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined): GoalPausedBy | null {
  if (!goal) return null
  if (goal.status !== 'paused') return null
  return goal.pausedBy === 'provider-limit' ? 'provider-limit' : 'user'
}

/**
 * What older versions wrote over a goal's progress at a usage limit, and left there after the goal continued or was
 * paused. A hold is told from `pausedBy`, so this text is never a goal's reason.
 */
const LEFT_BY_LIMIT: readonly string[] = [
  'Waiting for provider availability after a usage limit. Ramu will resume automatically.',
  'Usage limit reached. Auto-resume is off, so resume the goal when you are ready.',
]
/** A goal's reason as the person and the agent read it. */
export const goalReason = (reason: string | undefined): string =>
  reason && !LEFT_BY_LIMIT.includes(reason) ? reason : ''

/** Held at a provider's usage limit; Ramu continues it when the limit resets. */
export const isLimitHold = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goalHold(goal) === 'provider-limit'

/** Paused by the user: it stays paused until they resume it. */
export const isUserPaused = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goalHold(goal) === 'user'

/** Closed when its thread was marked done: it is history until the thread is reopened, whatever its status. */
export const goalClosed = (goal: (Pick<ChatGoal, 'status'> & Partial<Pick<ChatGoal, 'closed'>>) | null | undefined) =>
  !!goal?.closed

/** Ramu keeps working this goal: it is active, or waiting out a usage limit. */
export const goalContinues = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goal?.status === 'active' || isLimitHold(goal)

/** Active, but waiting for new input after a continuation that made no tool calls: no turn starts by itself. */
export const goalIdle = (goal: Pick<ChatGoal, 'status' | 'stall'> | null | undefined) =>
  goal?.status === 'active' && !!goal.stall?.idle

/** What the goal is doing, as one value: a limit hold and a user pause are different states with the same status. */
export type GoalState = ChatGoal['status'] | 'limit'

export const goalState = (goal: Pick<ChatGoal, 'status' | 'pausedBy'>): GoalState =>
  isLimitHold(goal) ? 'limit' : (goal.status as GoalState)

/** What an active goal waits for; null for one that runs, or is held some other way. */
export const goalWait = (
  goal: (Pick<ChatGoal, 'status'> & Partial<Pick<ChatGoal, 'waiting'>>) | null | undefined,
): GoalWait | null => (goal?.status === 'active' && goal.waiting) || null

/** A state in words: an English catalog key, with values for its `{0}`-style places. */
interface GoalWords {
  label: string
  values?: Record<string, string | number>
}

/** The time of day on this device, with the date when it is not today. */
function clockTime(at: number): string {
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(
    [],
    today
      ? { hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  )
}

/** What a goal waits for, in the words every surface uses. */
export function goalWaitWords(wait: GoalWait): GoalWords {
  switch (wait.on) {
    case 'checks':
      return { label: 'Waiting for checks' }
    case 'command':
      return (wait.count ?? 1) > 1
        ? { label: 'Waiting for {0} commands', values: { 0: wait.count! } }
        : { label: 'Waiting for a command' }
    case 'thread':
      return wait.title
        ? { label: 'Waiting for {0}', values: { 0: wait.title } }
        : { label: 'Waiting for another thread' }
    case 'time':
      return wait.until ? { label: 'Waiting until {0}', values: { 0: clockTime(wait.until) } } : { label: 'Waiting' }
    default:
      return { label: 'Waiting' }
  }
}

/** What a thread's goal chip shows: its state, never how many turns it has taken. */
export interface GoalRowView extends GoalWords {
  tone: 'run' | 'need' | 'ok' | 'idle'
}

/**
 * A goal's state on the desktop and the phone, in the chip, the sheet, the row above the message box and the summary:
 * running, waiting for something that ends by itself, blocked, paused, at a limit or done. Amber is for the two that stay
 * put until the person does something, and for a limit.
 */
export function goalRowStatus(
  goal: Pick<ChatGoal, 'status' | 'pausedBy' | 'stall'> & Partial<Pick<ChatGoal, 'waiting' | 'retryAt'>>,
): GoalRowView {
  const wait = goalWait(goal)
  if (wait) return { tone: 'idle', ...goalWaitWords(wait) }
  if (goalIdle(goal)) return { tone: 'idle', label: 'Waiting' }
  switch (goalState(goal)) {
    case 'completed':
      return { tone: 'ok', label: 'Done' }
    case 'blocked':
      return { tone: 'need', label: 'Blocked' }
    case 'turn-limit':
      return { tone: 'need', label: 'Turn limit reached' }
    case 'limit':
      return goal.retryAt
        ? { tone: 'need', label: 'Limit reached · until {0}', values: { 0: clockTime(goal.retryAt) } }
        : { tone: 'need', label: 'Limit reached' }
    case 'paused':
      return { tone: 'idle', label: 'Paused' }
    default:
      return { tone: 'run', label: 'Running' }
  }
}

/**
 * Why a goal stands where it does, newest first: what the agent recorded and what the provider's own loop said, which
 * often say the same. A surface shows the first and keeps the rest behind Show more.
 */
export function goalReasons(goal: Pick<ChatGoal, 'reason' | 'updatedAt' | 'native'>): string[] {
  const agent = goalReason(goal.reason).trim()
  const loop = goal.native?.reason?.trim() ?? ''
  const newest = (goal.native?.reasonAt ?? 0) > goal.updatedAt ? [loop, agent] : [agent, loop]
  return [...new Set(newest.filter(Boolean))]
}
