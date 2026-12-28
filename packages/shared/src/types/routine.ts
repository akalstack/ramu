import type { AgentSettings } from './agent'
import type { ForgeProblem, ForgeService } from './forge'
import type { WebhookTrigger } from '../webhooks'
import type { TimingRule } from './timing'
import type { ChannelKind, ChatTarget } from './channels'

export type RoutineRule =
  | { kind: 'once'; at: string }
  | { kind: 'daily'; time: string }
  | { kind: 'weekly'; time: string; weekdays: number[] }
  | { kind: 'monthly'; time: string; day: number }
  | { kind: 'interval'; minutes: number; anchor: string }
  | TimingRule
  | WebhookTrigger
  | ForgeTrigger
  | ConnectorTrigger
  | CheckTrigger
/** What a `forge` rule starts on: an issue or a pull request opened on the project's GitHub repositories. */
export type ForgeEvent = 'issue-opened' | 'pull-request-opened'
/**
 * The `forge` routine rule: no clock and no webhook address. The host looks at the project's GitHub repositories every
 * minute or two and starts a run for each issue or pull request opened since the routine was saved.
 */
export interface ForgeTrigger {
  kind: 'forge'
  event: ForgeEvent
  /** Only items carrying one of these labels when Ramu first sees them; empty takes any. */
  labels: string[]
  /** Skips items the account Ramu reads the repository with opened. */
  skipOwn: boolean
  /** Skips draft pull requests. */
  skipDrafts: boolean
}
/**
 * What a `connector` rule starts on. The host looks at the connector every minute or two, with no model call, and
 * starts a run for each item that appeared since its last look.
 */
export type ConnectorEvent = 'issue-assigned' | 'review-requested' | 'mail-received' | 'meeting-soon' | 'slack-reaction'
/** The `connector` routine rule: an event a connected service reports, such as an issue assigned to the person. */
export interface ConnectorTrigger {
  kind: 'connector'
  event: ConnectorEvent
  /** For new mail: only mail whose sender or subject contains this text; empty takes any. */
  match?: string
  /** For a meeting: how many minutes before it starts the run begins. */
  minutesBefore?: number
  /** For a Slack reaction: the emoji's name without colons, such as `eyes`. */
  emoji?: string
  /**
   * For an assigned issue: only this tracker's issues, as Work → Issues names it (`jira`, `linear`, `github` or
   * `gitlab`); absent takes every tracker connected on the host.
   */
  tracker?: string
}
/** One branch a `checks` rule watches, in a repository of the routine's project named by its remote's `owner/repo`. */
export interface CheckTarget {
  repo: string
  /** Null for the repository's default branch, whatever it is called. */
  branch: string | null
}
/**
 * The `checks` routine rule ("Check failed"): no webhook. The host reads the CI runs on the chosen branches of the
 * project's repositories (GitHub Actions, GitLab pipelines, Bitbucket Pipelines, Azure Pipelines) and starts one run for
 * each run that failed after the routine was saved. A run the CI host never ran (no runner) is not a failure.
 */
export interface CheckTrigger {
  kind: 'checks'
  /** Empty watches the default branch of every repository in the project. */
  targets: CheckTarget[]
  /** Also the branches of the person's own open pull requests in those repositories. */
  myPullRequests: boolean
}
/** How a `checks` routine's look at its CI went last, for its page and editor. */
export interface CheckTriggerStatus {
  /**
   * `watching` read every branch; `missing-permission` was refused (it asks again after an hour, or once the routine is
   * saved); `rate-limited` and `unavailable` back off and try again; `host-busy` waits while the host is under pressure;
   * `no-repository` found no repository on a supported Git host in the project.
   */
  state: 'watching' | 'missing-permission' | 'rate-limited' | 'unavailable' | 'host-busy' | 'no-repository'
  /** When this was found. */
  at: number
  /** The branches read, by repository; a default branch is named as it is now. */
  watching: { repo: string; branch: string; host: ForgeService }[]
  /** The refused or failed read, for the token note. */
  problem?: ForgeProblem
}
/**
 * What a run does after its prompt, in the same thread, each once the one before has finished: `ask` sends another
 * message as the person's, `check` runs a command in the thread's folder (a failure goes back to the agent to fix, twice
 * at most), and `approve` waits for the person to approve or decline before going on.
 */
export type RoutineStep =
  { kind: 'ask'; prompt: string } | { kind: 'check'; command: string } | { kind: 'approve'; question: string }
/** The most steps a routine runs after its prompt. */
export const MAX_ROUTINE_STEPS = 10
export interface RoutineLimit {
  usd?: number
  planPercent?: number
}
/** What a routine's runs used this calendar month, in the units its limit uses. */
export interface RoutineSpend {
  usd: number
  planPercent: number
  /** Whether the routine's login pays per token, so dollars mean something to the person. */
  billed: boolean
}
/** About how often a routine starts in a month and what a run costs, for the estimate beside its limit. */
export interface RoutineEstimate {
  /** Times it starts in the next 30 days; null when events start it. */
  runsPerMonth: number | null
  /** Whether its login pays per token, so the estimate and limit are in dollars rather than a share of the plan. */
  billed: boolean
  /** What one of its runs used on average over the last 30 days; null before it has run. */
  perRun: { usd: number; planPercent: number } | null
  /** A message alone: its runs make no model call. */
  free: boolean
}
export interface RoutineInput {
  name: string
  /** What a run asks a thread to do; empty for a reminder that is only a message. */
  prompt: string
  /**
   * A message for the person, sent at each time (and as each heads-up) with no model call, even when the run's prompt
   * fails. A routine with only a message is a reminder.
   */
  message?: string
  /**
   * The chat `message` is posted in, instead of reaching the person. Only for a routine with no prompt; each post
   * is a run, which fails when the message does not go out.
   */
  deliver?: ChatTarget
  projectId: string
  workspaceId?: string | null
  sourceTaskId?: string | null
  /**
   * The thread each run sends its prompt into, as a message from the person, with that thread's own agent and settings.
   * Without it each run starts a new thread with `settings`.
   */
  targetTaskId?: string | null
  /**
   * The chat app conversation, by its own thread, that asked for the routine: each run's final answer is posted there,
   * or the message itself when there is no prompt. Not used with `targetTaskId` or `deliver`, which say where it goes.
   */
  answerTaskId?: string | null
  timezone: string
  rule: RoutineRule
  missedPolicy: 'latest' | 'skip'
  settings: AgentSettings
  /**
   * The most a routine's runs may use in a calendar month: `usd` (estimated at API prices) on a login that pays per
   * token, `planPercent` (points of the plan's weekly usage window) on a subscription. A start at the limit is refused
   * and the routine pauses; the person's own work never counts against it.
   */
  limit?: RoutineLimit
  /**
   * Where each run's prompt goes. `auto` (the default) continues the last run's thread when the run is about the same
   * subject, picks up its unfinished work or follows while its prompt cache is warm, and starts a new thread otherwise,
   * by the rule in `threadReuse.ts`. `new` always starts one. A `targetTaskId` always sends into that thread.
   */
  thread?: 'auto' | 'new'
  /** More events that start runs besides `rule`, such as a nightly rule that also runs for each new issue. */
  alsoOn?: ForgeTrigger[]
  /** Every run only reads: its thread cannot change files or run commands that write, whatever the defaults allow. */
  readOnly?: boolean
  /** Runs only in this identity's projects, on its logins and with its notes; unset follows each project's identity. */
  identityId?: string
  /** Run after the prompt, which is step 1. Without them a run ends with the prompt's turn. */
  steps?: RoutineStep[]
  /**
   * The linked host, by its durable id, that keeps a copy of this routine and takes it over while this host is
   * unreachable. Unset picks a linked host that keeps working while away; null has no standby.
   */
  standbyHostId?: string | null
  /**
   * A one-shot wait on an event rule: the first matching event or `by`, whichever comes first, runs it once, and then
   * it deletes itself.
   */
  once?: boolean
  /** A wait's deadline, an ISO time with an offset; a span such as "in 3 days" is read into one when it is saved. */
  by?: string
}
/** The chat or thread a routine sends into, as its host reads it now. */
export interface RoutineDestination {
  kind: 'chat' | 'thread'
  /** Null once it is deleted and the host no longer remembers it. */
  title: string | null
  state: 'open' | 'done' | 'archived' | 'deleted'
  /** The linked chat app whose conversation this is, where each run's answer goes. */
  app?: ChannelKind
}
export interface Routine extends RoutineInput {
  /** Set by the host on a routine with a `targetTaskId`; never stored. */
  destination?: RoutineDestination
  /** The conversation of `answerTaskId`, set by the host; never stored. */
  answers?: RoutineDestination
  /**
   * Set by the host on a routine asked for in a chat app before its results went back there: the app it can send them
   * to. Answered once with `routines.answerChatOffer`; never stored.
   */
  chatOffer?: ChannelKind
  id: string
  state: 'active' | 'paused' | 'completed'
  nextRunAt: number | null
  createdAt: number
  /** When the person last opened one of its results; unset counts from when it was made. */
  seenAt?: number
  /** When **Snooze** sends the message again; cleared once it has. */
  snoozedUntil?: number
  /** Set when repeated failures paused the routine; cleared when it is resumed. */
  pausedReason?: string
  /** Failed runs up to this point in the run history no longer count towards pausing (set on an edit or a resume). */
  failuresAfter?: number
  /**
   * Set on a webhook routine. Its address is a credential (anyone holding it can send requests), so it is not here,
   * where viewer devices can read it; `routines.webhook` gives it to full-access devices.
   */
  webhook?: {
    hasSecret: boolean
    /** `owner/repo` when Ramu created the webhook on that GitHub repository. */
    github?: string
  }
  /**
   * Raised by every takeover and move. Runs record it, and a host that learns of a higher term for a routine it runs
   * stops running it, so one copy is active.
   */
  term?: number
  /** This host took the routine over while the host it ran on was offline; cleared by Move back or Dismiss. */
  movedFrom?: { hostId: string; hostName: string; at: number }
  /** Set on a `checks` routine once it has looked at its CI; cleared when it is saved. */
  checkStatus?: CheckTriggerStatus
}
/**
 * A routine another host runs, kept here because this host is its standby. It does not run here unless this host takes
 * it over; it holds no secrets, and a takeover uses this host's own sign-ins.
 */
export interface RoutineCopy {
  id: string
  name: string
  /** The durable id and name of the host it runs on. */
  hostId: string
  hostName: string
  term: number
  state: Routine['state']
  nextRunAt: number | null
  timezone: string
  /** When this host last heard from or reached the routine's host. */
  lastReachedAt: number
  /** Why this host could not take it over when its host went offline. */
  error?: string
}
/** How routines here fail over: this host, the linked hosts, each routine's standby and the copies kept here. */
export interface RoutineFailoverStatus {
  hostId: string
  hostName: string
  /** Linked hosts a routine can move to or stand by on; `hostId` is absent until that host has answered. */
  links: { id: string; name: string; hostId?: string; keepsWorking: boolean }[]
  /** Each routine's standby by durable host id, null when it has none. */
  standbys: Record<string, string | null>
  copies: RoutineCopy[]
}
/** One request a webhook routine received, and what came of it. */
export interface WebhookDelivery {
  id: string
  routineId: string
  receivedAt: number
  /**
   * `started` queued a run; `coalesced` joined one already waiting for the same subject; `test` and `replayed` were
   * started from Ramu. The rest started nothing, and `detail` says why.
   */
  outcome:
    'started' | 'coalesced' | 'test' | 'replayed' | 'filtered' | 'duplicate' | 'bad-signature' | 'paused' | 'invalid'
  summary: string
  detail: string | null
  runId: string | null
  /** The fields the prompt received (or would have), kept so a delivery can be replayed. */
  excerpt: string
}
export interface RoutineRun {
  id: string
  routineId: string
  dueAt: number
  taskId: string | null
  sessionId: string | null
  /**
   * `completed` means the run succeeded. `needs-input` waits for a person (a question, or a goal that is blocked or out of
   * turns), `cancelled` was stopped by the user, and `interrupted` was cut off by a restart or an unresumed usage limit.
   */
  status: 'queued' | 'running' | 'needs-input' | 'completed' | 'failed' | 'missed' | 'interrupted' | 'cancelled'
  attempts: number
  retryAt: number | null
  error: string | null
  createdAt: number
  /** What started it: a webhook or event (`issue-opened`, `pull-request-opened`); absent for the clock or Run now. */
  trigger?: string
  /** The routine's term when this run was queued: which host's copy of the routine started it. */
  term?: number
  /** Where a run of a routine with steps is: `at` 1 is the prompt, so `count` is the steps plus one. */
  step?: { at: number; count: number; kind: 'prompt' | RoutineStep['kind'] }
}
