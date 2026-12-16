import type { AgentProvider } from './agent'

export interface GoalPreferences {
  mode: 'auto' | 'manual'
  /** Automatic follow-up turns per goal; null means unlimited. Initial and user turns do not count. */
  maxTurns: number | null
  /** Goals use each provider's own /goal loop when it has one. A host from before the setting sends none: read it as on. */
  native: boolean
  /** Per provider, whether its own /goal loop drives goals: `default` follows `native` (Cursor's stays off). */
  providerOverrides: Record<NativeGoalProvider, NativeGoalChoice>
}
export type NativeGoalChoice = 'default' | 'on' | 'off'
type NativeGoalProvider = 'codex' | 'claude-code' | 'opencode' | 'cursor'
export const DEFAULT_GOAL_PREFERENCES: GoalPreferences = {
  mode: 'auto',
  maxTurns: 10,
  native: true,
  providerOverrides: { codex: 'default', 'claude-code': 'default', opencode: 'default', cursor: 'default' },
}

/**
 * Which providers have a /goal loop Ramu can drive. `on`: used unless the person turns it off. `opt-in`: used only when
 * the person turns it on for that provider (its loop is known to misbehave). Absent: Ramu's own loop always.
 */
export const NATIVE_GOAL_SUPPORT: Record<NativeGoalProvider, 'on' | 'opt-in'> = {
  codex: 'on',
  'claude-code': 'opt-in',
  opencode: 'on',
  cursor: 'opt-in',
}

/** Whether goals on `provider` should be driven by its own /goal loop, by the settings alone. */
export function wantsNativeGoal(
  preferences: { native?: boolean; providerOverrides?: Partial<GoalPreferences['providerOverrides']> },
  provider: AgentProvider,
) {
  if (!(provider in NATIVE_GOAL_SUPPORT)) return false
  const support = NATIVE_GOAL_SUPPORT[provider as NativeGoalProvider]
  const override = preferences.providerOverrides?.[provider as NativeGoalProvider]
  if (override === 'on' || override === 'off') return override === 'on'
  return support === 'on' && preferences.native !== false
}
/** The automatic follow-up turns this goal may take: its own limit when the person set one, else Settings'. */
export function goalTurnLimit(goal: Pick<ChatGoal, 'maxTurns'>, preferences: Pick<GoalPreferences, 'maxTurns'>) {
  return goal.maxTurns === undefined ? preferences.maxTurns : goal.maxTurns
}
type TurnsCopy = [key: string, values: Record<string, number>]
/**
 * A goal's automatic turns against its limit, as translation keys with values: `short` for a header (null before the
 * first turn), `long` for the goal's details (null for a goal that completed without any). A completed goal only says
 * how many it ran.
 */
export function goalTurnsCopy(
  goal: Pick<ChatGoal, 'status' | 'turns' | 'maxTurns'>,
  preferences: Pick<GoalPreferences, 'maxTurns'>,
): { short: TurnsCopy | null; long: TurnsCopy | null } {
  const { turns } = goal
  const done = goal.status === 'completed'
  const limit = done ? null : goalTurnLimit(goal, preferences)
  const short: TurnsCopy | null = !turns
    ? null
    : limit === null
      ? ['turn {0}', { 0: turns }]
      : ['turn {0} of {1}', { 0: turns, 1: limit }]
  if (done) return { short, long: !turns ? null : [turns === 1 ? '1 turn used' : '{0} turns used', { 0: turns }] }
  return {
    short,
    long:
      limit === null
        ? [turns === 1 ? '1 turn used · no limit' : '{0} turns used · no limit', { 0: turns }]
        : ['{0} of {1} turns used · {2} left', { 0: turns, 1: limit, 2: Math.max(0, limit - turns) }],
  }
}
/** Limits a goal can take instead of Settings', the common ones a person reaches for. */
export const GOAL_LIMIT_CHOICES = [5, 10, 20, 50, 100]
/**
 * A goal stopped at its turn limit, for the notice above the message box: how far it got, how many turns Resume gives
 * it, and the limits that would let it carry on. Null in any other state, which has no such notice.
 */
export function goalLimitNotice(
  goal: Pick<ChatGoal, 'status' | 'turns' | 'maxTurns'> | null | undefined,
  preferences: Pick<GoalPreferences, 'maxTurns'>,
): { turns: number; more: number; raise: number[] } | null {
  if (goal?.status !== 'turn-limit') return null
  return {
    turns: goal.turns,
    more: goalTurnLimit(goal, preferences) ?? goal.turns,
    raise: GOAL_LIMIT_CHOICES.filter((limit) => limit > goal.turns),
  }
}
/** What the agent reports when it declares a goal complete: each check it ran and the files it changed. */
export interface GoalEvidence {
  checks: { name: string; passed: boolean; output?: string }[]
  /** Files the agent changed. */
  changedFiles: string[]
  /** Uncommitted files the agent did not change (the user's, another thread's). */
  otherChanges?: string[]
  /**
   * Files changed in the checkout while the goal ran that neither list names, recorded by Ramu. Shown with the
   * completion rather than refusing it: threads share checkouts, and another thread's edits must not hold this one.
   */
  unlisted?: string[]
}
/**
 * What a goal keeps of that report once it was accepted: the files, never the checks. The checks are read when the
 * agent reports them, to accept or refuse the claim, and a list of them kept afterwards only read as history.
 */
export type GoalFiles = Omit<GoalEvidence, 'checks'>
/** Who holds a paused goal: the user (it never resumes by itself) or a provider's usage limit (it resumes at the reset). */
export type GoalPausedBy = 'user' | 'provider-limit'
export interface ChatGoal {
  id: string
  objective: string
  /** `paused` covers both holds; `pausedBy` tells them apart. */
  status: 'active' | 'completed' | 'blocked' | 'paused' | 'turn-limit'
  /** Only meaningful while `status` is `paused`. Absent means the user paused it. */
  pausedBy?: GoalPausedBy
  /** When the person's hold began, so only what they ask after it lets another thread resume the goal. */
  pausedAt?: number
  /** The thread that started this one and last resumed its goal; absent when the person resumed it. */
  resumedBy?: { taskId: string; title: string }
  turns: number
  /** This goal's own limit on automatic turns, set from the goal itself; absent follows Settings, null is no limit. */
  maxTurns?: number | null
  reason: string
  updatedAt: number
  retryAt?: number
  retryDelay?: number
  /** The files the agent's accepted report named; kept on a completed goal. */
  evidence?: GoalFiles
  /**
   * Stall detection: what the last continuation left behind, and how many continuations in a row left the same.
   * `idle`: the last continuation made no tool calls, so the goal stays active but starts no turn by itself until new
   * input arrives (a message, a thread's report, a finished command, an answer).
   */
  stall?: { fingerprint: string; unchanged: number; seq: number; idle?: true }
  /**
   * Ramu closed the goal because its thread was marked done: it is kept `paused` by the user, so it never claims
   * unfinished work and never continues by itself. Reopening the thread drops this and leaves the goal paused, for
   * Resume. `verified` is false; goals closed by earlier releases may say true and are `completed`.
   */
  closed?: { at: number; verified: boolean }
  /** The provider's own /goal loop this goal was handed to; absent while Ramu's own loop drives it. */
  native?: NativeGoalState
}

/** A goal handed to a provider's own /goal loop: what that loop last reported, as Ramu keeps it. */
export interface NativeGoalState {
  provider: AgentProvider
  /** The provider's loop is driving the turns now; false once it stopped, was cleared or handed the goal back. */
  armed: boolean
  /** Rounds the provider's loop ran. */
  rounds?: number
  /** Tokens and seconds the provider counted for its goal. */
  tokens?: number
  seconds?: number
  /** The provider's last reason, such as its evaluator's verdict. */
  reason?: string
  /** The provider's loop said the goal is met; Ramu's own checks decide. */
  done?: boolean
  /** Ramu's checks failed once after the provider said done and the goal went back to the provider; a second failure blocks it. */
  retried?: boolean
  /** What Ramu sends with its own next turn before handing the goal back: why its checks did not accept the claim. */
  handBack?: string
}
