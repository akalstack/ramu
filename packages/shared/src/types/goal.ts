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
type GoalProvider = NativeGoalProvider | 'antigravity'
export const DEFAULT_GOAL_PREFERENCES: GoalPreferences = {
  mode: 'auto',
  maxTurns: 10,
  native: true,
  providerOverrides: { codex: 'default', 'claude-code': 'default', opencode: 'default', cursor: 'default' },
}

/**
 * Which providers have their own goal loop, the only thing that runs a goal. `opt-in`: offered only when the person turns
 * it on for that provider (its loop is known to misbehave). Absent: the provider takes no goal.
 */
export const NATIVE_GOAL_SUPPORT: Record<GoalProvider, 'on' | 'opt-in'> = {
  codex: 'on',
  'claude-code': 'on',
  opencode: 'on',
  antigravity: 'on',
  cursor: 'opt-in',
}

/** Whether a thread on `provider` takes goals: its provider has a goal loop, and an opt-in one is turned on. */
export function wantsNativeGoal(
  preferences: { providerOverrides?: Partial<GoalPreferences['providerOverrides']> } | undefined,
  provider: AgentProvider,
) {
  const support = NATIVE_GOAL_SUPPORT[provider as GoalProvider] as 'on' | 'opt-in' | undefined
  if (support !== 'opt-in') return support === 'on'
  return preferences?.providerOverrides?.[provider as NativeGoalProvider] === 'on'
}
/** What the agent reports when it declares a goal complete: each check it ran and the files it changed. */
export interface GoalEvidence {
  checks: { name: string; passed: boolean; output?: string }[]
  /** Files the agent changed. */
  changedFiles: string[]
  /** Uncommitted files the agent did not change (the user's, another thread's). */
  otherChanges?: string[]
  /**
   * Files changed in the checkout while the goal ran that neither list names, recorded by earlier releases and still
   * shown with their completions.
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
  /** The provider's own /goal loop this goal was handed to; absent before the first hand-over. */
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
