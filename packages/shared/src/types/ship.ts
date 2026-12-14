import type { FlakyTest } from '../flakyTests'
import type { FullSuitePlace } from '../landing'
import type {
  DeliveryRecommendation,
  EffectiveDelivery,
  FinishLine,
  SettingSource,
  ShipLimits,
  ShipOptions,
} from '../ship'

/** A project's Ship settings as its menu shows them. */
export interface ShipProjectStatus {
  /** The person's choice for this project on this host; null follows the suggestion. */
  chosen: FinishLine | null
  /** What Ramu suggests from the repository: review for a team's, further for a personal one. */
  suggested: FinishLine
  /** The earliest finish line the repositories' committed `ramu.json` allows; null sets no limit. */
  repositoryLimit: FinishLine | null
  /** Where shipping stops: the choice or suggestion, held to the repository's limit. */
  finishLine: FinishLine
  limits: ShipLimits
  /** What Ship may do here without asking, after the person's choices and the repository's limits. */
  options: ShipOptions
  /** Options the repositories' committed `ramu.json` turns off; the person cannot turn these on. */
  forbidden: (keyof ShipOptions)[]
  /** The project's first production deploy was allowed, so `autoDeploy` now applies. */
  deployedOnce: boolean
  /** How Ramu recommends this project's threads end, read from its repositories. */
  recommended: DeliveryRecommendation
  /** The person chose this project's delivery settings; until then it works as before and offers to choose once. */
  decided: boolean
  /**
   * Where the lander runs a batch's full suite: the person's choice on this host, the repositories' committed
   * `deliver.fullSuite`, and the place that applies (the choice, else the repository's, else this host).
   */
  fullSuite: { chosen: FullSuitePlace | null; repository: FullSuitePlace | null; place: FullSuitePlace }
  /** What Deliver does by default: the repositories' committed `deliver.mode`, held to their limits; older hosts omit it. */
  deliverMode?: import('../ship').DeliveryMode
  /**
   * Tests that failed while Deliver landed this project's threads and passed when run again, by repository, the most
   * recently seen first; older hosts omit it.
   */
  flakyTests?: (FlakyTest & { repo: string })[]
  /** A model reviews the change about to land beside the checks, on this host; older hosts omit it. */
  preLandReview?: boolean
  /**
   * What Deliver, `thread_deliver`, the lander and Ship do: the project's `ramu.json` over the person's choice over the
   * default, and where it comes from; older hosts omit it.
   */
  delivery?: EffectiveDelivery
  /** Where each delivery setting's value comes from, and which of the person's values `ramu.json` overrides. */
  sources?: DeliverySources
  /** The delivery settings only the repositories' committed `ramu.json` sets, shown read-only; older hosts omit it. */
  repository?: RepositoryRules
  /** The Project scope: each repository's `ramu.json` in the project's checkout, and what its default branch has. */
  project?: ProjectRepository[]
}

/** Where each delivery setting shown in a project's settings comes from. */
export interface DeliverySources {
  finishLine: SettingSource
  options: Record<keyof ShipOptions, SettingSource>
  limits: Record<keyof ShipLimits, SettingSource>
  fullSuite: SettingSource
  /** The pre-land review is only ever the person's, on this host. */
  preLandReview: Exclude<SettingSource, 'ramu.json'>
  /** The person set these on this host, and the project's `ramu.json` overrides them. */
  overridden: { finishLine: boolean; fullSuite: boolean; options: (keyof ShipOptions)[] }
}

/** What the repositories' committed `ramu.json` set for delivery that the app has no setting for. */
export interface RepositoryRules {
  /** The checks the lander runs before main moves, as `deliver.checks` names them; empty when none are committed. */
  checks: string[]
  /** Where the checks come from: `deliver.checks`, the stack's test and build, or nowhere yet. */
  checksFrom: 'deliver' | 'stack' | 'none'
  /** The person said to deliver without checks and stop asking, on this host. */
  checksSkipped: boolean
  /** `deliver.after` stages, as target and environment. */
  stages: { target: string; env: string; approve: boolean }[]
}

type ProjectValues = Partial<Record<import('../projectConfigEdit').ProjectSettingKey, string | number | boolean>>

/** One repository's `ramu.json` as the Project scope edits it. */
export interface ProjectRepository {
  repoId: string
  repo: string
  /** The file Ramu edits: the one the checkout has, else `ramu.json`. */
  file: 'ramu.json' | '.ramu/config.json'
  /** Whether the checkout has the file yet. */
  exists: boolean
  /** Why the checkout's file can't be edited (it isn't valid JSON); null when it can. */
  error: string | null
  /** What the JSON parser said, when the file is not valid JSON. */
  errorDetail: string | null
  /** The Project settings in the checkout's file, edits not committed yet included. */
  values: ProjectValues
  /** The same settings as the default branch has them, which is what applies. */
  committed: ProjectValues
  /** The checkout's file has changes Git hasn't committed. */
  edited: boolean
  /** The branch Ramu reads `ramu.json` from; a change applies once it is there. */
  defaultBranch: string | null
}

/** What writing one Project setting would change, for the confirm dialog. */
export interface ProjectEditPreview {
  repoId: string
  repo: string
  file: 'ramu.json' | '.ramu/config.json'
  /** The checkout's file now; null when it doesn't exist yet. */
  before: string | null
  after: string
  /** The change as a short line diff. */
  diff: string
  /** The file already has edits not committed, which the change keeps. */
  edited: boolean
  defaultBranch: string | null
}

/** Something Ship did without the person asking, listed in Needs you's Done with Open and Undo. */
export interface ShipActivity {
  id: string
  /** A fix pushed for failing checks, or replies posted to reviewers after a review round. */
  kind: 'checks-fixed' | 'replies-sent'
  taskId: string
  sessionId: string
  /** The thread's title when it was listed. */
  title: string
  url: string
  /** The pull request's number, when its address has one. */
  number: number | null
  /** A pushed fix's commits: everything after `from` up to and including `to`. */
  from?: string
  to?: string
  /** How many replies were posted. */
  replies?: number
  at: number
  /** When the person undid it with a revert. */
  undoneAt?: number
}
