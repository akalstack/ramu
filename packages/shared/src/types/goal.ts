import type { AgentProvider } from './agent'

export interface GoalPreferences {
  mode: 'auto' | 'manual'
  /** Automatic follow-up turns per goal; null means unlimited. Initial and user turns do not count. */
  maxTurns: number | null
}
export const DEFAULT_GOAL_PREFERENCES: GoalPreferences = {
  mode: 'auto',
  maxTurns: 10,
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
/** What an active goal waits for: something that ends by itself, on which Ramu carries the goal on. */
export interface GoalWait {
  /** `other` is a sub-agent, or a message about to go out. */
  on: 'checks' | 'command' | 'thread' | 'time' | 'other'
  /** How many commands, when more than one. */
  count?: number
  /** The pull request whose checks run, by its number. */
  pullRequest?: number
  threadId?: string
  title?: string
  /** When it looks again. */
  until?: number
}
export interface ChatGoal {
  id: string
  objective: string
  /** `paused` covers both holds; `pausedBy` tells them apart. */
  status: 'active' | 'completed' | 'blocked' | 'paused' | 'turn-limit'
  /**
   * Set while an `active` goal waits: it takes no turns and needs nothing from the person. The status stays `active`, so
   * an app or host that knows no waits reads a goal that goes on by itself, which is true.
   */
  waiting?: GoalWait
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
  /** When it gave that reason, to tell which of its and the agent's is newer. Absent from older hosts. */
  reasonAt?: number
  /** The provider's loop said the goal is met; Ramu's own checks decide. */
  done?: boolean
  /** Ramu's checks failed once after the provider said done and the goal went back to the provider; a second failure blocks it. */
  retried?: boolean
  /** What Ramu sends with its own next turn before handing the goal back: why its checks did not accept the claim. */
  handBack?: string
}
