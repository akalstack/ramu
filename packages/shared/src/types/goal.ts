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
  'claude-code': 'on',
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
  /** The files the agent's accepted report named; kept on a completed goal. */
  evidence?: GoalFiles
  /** A completion claim waiting for the verification command to run after the agent's turn ends. */
  claim?: {
    reason: string
    evidence: GoalFiles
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
  /**
   * Stall detection: what the last continuation left behind, and how many continuations in a row left the same.
   * `idle`: the last continuation made no tool calls, so the goal stays active but starts no turn by itself until new
   * input arrives (a message, a thread's report, a finished command, an answer).
   */
  stall?: { fingerprint: string; unchanged: number; seq: number; idle?: true }
  /**
   * Ramu closed the goal because its thread was marked done. `verified`: its last check passed, so it is `completed`;
   * otherwise it is closed without verification and kept `paused` by the user, so it never claims unchecked work and
   * never continues by itself. Reopening the thread drops this and leaves the goal paused, for Resume.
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
