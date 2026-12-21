import type { AgentProvider, ReasoningEffort } from './agent'

/** A provider, model, effort and service tier to continue with. */
export interface FallbackStep {
  id: string
  provider: AgentProvider
  model: string
  effort: ReasoningEffort | null
  serviceTier?: 'standard' | 'fast'
  /**
   * The login a row of the fallback order runs on, `default` being the provider's main one. Unset leaves the choice to
   * Ramu: the thread's own login, else the provider's first, else one billed through an API key.
   */
  accountId?: string
}
/** Percent of a usage window at which Ramu moves on; null waits for the limit itself. */
export type SwitchThreshold = 80 | 90 | 95 | null
export interface FallbackPreferences {
  switchAt: SwitchThreshold
  /** Models ranked best first: a chat uses the highest one with room. Unset uses the built-in Claude Code, then Codex. */
  order?: FallbackStep[]
  /**
   * Whether a thread at a usage limit continues by itself when the limit resets. A thread's own `AgentSettings.autoResume`
   * overrides it. Saved preferences without it parse as true, so there is no migration. See `effectiveAutoResume`.
   */
  autoResume: boolean
}
/**
 * Ramu's advisor: a model on any provider that main threads can consult, in a read-only review thread that reports back.
 * While on, Claude Code's own advisor serves a Claude step in Claude threads and is off otherwise.
 */
export interface AdvisorPreferences {
  enabled: boolean
  step: FallbackStep | null
}
export const DEFAULT_ADVISOR_PREFERENCES: AdvisorPreferences = { enabled: false, step: null }
/**
 * Review before pull requests: a read-only thread checks a branch before its pull request opens. step null runs a
 * second provider's model when one is signed in, since the value is a look by a different model.
 */
export interface PullRequestReviewPreferences {
  enabled: boolean
  step: FallbackStep | null
}
export const DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES: PullRequestReviewPreferences = { enabled: false, step: null }
export const DEFAULT_FALLBACK_PREFERENCES: FallbackPreferences = { switchAt: null, autoResume: true }

/**
 * Where a thread's next message would run, derived by the host from the same routing the send uses.
 * `unknown` means routing cannot be determined (no preferences or readings yet); clients must not guess.
 */
export type NextMessageRoute = (
  | { state: 'unknown' }
  | { state: 'stays' }
  | {
      state: 'switch'
      provider: AgentProvider
      model: string
      accountId?: string
      reason: string
      /** The person chose to keep the current provider, so the switch will not happen until released. */
      held: 'message' | 'chat' | null
    }
) & {
  /**
   * While a usage limit holds the thread: the best place with room for the person to continue on in one press. It may be
   * another subscription login, which Ramu never takes by itself.
   */
  choice?: import('../chat/startLimit').LimitChoice
  /** While a usage limit holds the thread: why no fallback takes over. Absent once one can. */
  noFallback?: import('../providers/routing').NoFallbackReason
}
