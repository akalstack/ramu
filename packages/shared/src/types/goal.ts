export interface GoalPreferences {
  mode: 'auto' | 'manual'
  /** Automatic follow-up turns per goal; null means unlimited. Initial and user turns do not count. */
  maxTurns: number | null
}
export const DEFAULT_GOAL_PREFERENCES: GoalPreferences = { mode: 'auto', maxTurns: 10 }
/** The automatic follow-up turns this goal may take: its own limit when the person set one, else Settings'. */
export function goalTurnLimit(goal: Pick<ChatGoal, 'maxTurns'>, preferences: Pick<GoalPreferences, 'maxTurns'>) {
  return goal.maxTurns === undefined ? preferences.maxTurns : goal.maxTurns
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
/** The result of the goal's verification command, run by Ramu after a completion claim. */
export interface GoalCheck {
  command: string
  ok: boolean
  /** The exit code; null when the command could not run or was ended by the time limit. */
  code?: number | null
  timedOut?: boolean
  /** The end of the combined output, with credentials removed. */
  output: string
  at: number
  /** Set once the output has been sent to the agent as a continuation, so it is not repeated. */
  delivered?: boolean
  /** A quick check Ramu left out because the host was under heavy load; it runs again after the next turn with changes. */
  skipped?: boolean
}
/** Who holds a paused goal: the user (it never resumes by itself) or a provider's usage limit (it resumes at the reset). */
export type GoalPausedBy = 'user' | 'provider-limit'
export interface ChatGoal {
  id: string
  objective: string
  /** `paused` covers both holds; `pausedBy` tells them apart. */
  status: 'active' | 'completed' | 'blocked' | 'paused' | 'turn-limit'
  /** Only meaningful while `status` is `paused`. Absent means the user paused it. */
  pausedBy?: GoalPausedBy
  turns: number
  /** This goal's own limit on automatic turns, set from the goal itself; absent follows Settings, null is no limit. */
  maxTurns?: number | null
  reason: string
  updatedAt: number
  retryAt?: number
  retryDelay?: number
  /** A command the user set. When the agent claims completion Ramu runs it in the workspace; only a pass completes the goal. */
  verify?: string
  /** The evidence the agent gave; kept on a completed goal. */
  evidence?: GoalEvidence
  /** A completion claim waiting for the verification command to run after the agent's turn ends. */
  claim?: {
    reason: string
    evidence: GoalEvidence
    at: number
    /** Fingerprint of instruction/request events when evidence was accepted; survives restart. */
    inputState: string
  }
  /** The latest verification run. A failure is sent to the agent with the next continuation. */
  check?: GoalCheck
  /**
   * The quick check from the default branch's ramu.json (`stack.quickCheck`), shown so the person can turn it off. Ramu
   * reads the command again from the default branch before every run.
   */
  quickCommand?: string
  /** `false` turns the quick check off for this goal; absent runs it whenever the project names one. */
  quickCheck?: boolean
  /** The latest quick check after a turn that changed files. A failure is sent to the agent with the next continuation. */
  quick?: GoalCheck
  /** Stall detection: what the last continuation left behind, and how many continuations in a row left the same. */
  stall?: { fingerprint: string; unchanged: number; seq: number }
  /**
   * Ramu closed the goal because its thread was marked done. `verified`: its last check passed, so it is `completed`;
   * otherwise it is closed without verification and kept `paused` by the user, so it never claims unchecked work and
   * never continues by itself. Reopening the thread drops this and leaves the goal paused, for Resume.
   */
  closed?: { at: number; verified: boolean }
}
