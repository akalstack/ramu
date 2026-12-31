import { heldByPause } from '../workspace/chatPause'
import { systemTimezone } from '@ramu/shared/workspace/timezone'
import { withUsableLogin } from '../providers/providerBinaries'
import { cleanLabel, clipText } from '@ramu/shared/text'
import { randomBytes, randomUUID } from 'node:crypto'
import { chatTargetTitle, isChatId } from '@ramu/shared/chat/chatTargets'
import { ChannelNotReady } from '../connectors/channels/transport'
import { DateTime } from 'luxon'
import { nextTiming, nextTimingEvent, timingRuleSchema, upcomingTimings } from './timing'
import { describeTiming, english } from '@ramu/shared/timingWords'
import { asTiming, untimedRule } from '@ramu/shared/routineTriggers'
import { CHECK_HOST_NAMES, MAX_CHECK_TARGETS } from '@ramu/shared/checkTriggers'
import { waitDay, waitDeadline, waitDeadlineProblem, waitLabel } from '@ramu/shared/routineWaits'
import { markReadOnly } from '../agent/readOnlyThreads'
import { conversationPlace, isConversationThread } from '../workspace/channelThreads'
import { chooseThread } from '@ramu/shared/threadReuse'
import { threadCandidate } from './threadCandidate'
import { z } from 'zod'
import type { Db } from '../db'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'
import type { AdmissionQueue } from './admission'
import { endedTurnOutcome, threadOutcome } from './threadOutcome'
import type { ThreadRoutine, ThreadRoutines } from '@ramu/shared/chat/threadRoutines'
import { redactSecrets } from '@ramu/shared/secrets'
import { cappedAccess, missedRunAfterTakeover } from '@ramu/shared/routineFailover'
import type { OpenedItem } from '../workspace/forge/github'
import type { Page } from '@ramu/shared/paging'
import { pageOf, readCursor } from '../paging'
import {
  CHANNEL_APP_NAMES,
  type ChannelKind,
  MAX_ROUTINE_STEPS,
  NO_PROJECT,
  type CheckTriggerStatus,
  type ConnectorEvent,
  type ForgeService,
  type ForgeEvent,
  type Routine,
  type RoutineDestination,
  type RoutineInput,
  type ChatTarget,
  CHANNEL_KINDS,
  type AgentProvider,
  type RoutineEstimate,
  type RoutineSpend,
  type RoutineRule,
  type RoutineRun,
  type RoutineStep,
  type WebhookDelivery,
} from '@ramu/shared/types'
import {
  MAX_WEBHOOK_FILTERS,
  WEBHOOK_PRESETS,
  describeRequest,
  excerpt,
  failedFilter,
  isWebhookPath,
  renderKey,
  sampleRequest,
  webhookPrompt,
  type RunOrigin,
  type WebhookRequest,
  type WebhookTrigger,
} from '@ramu/shared/webhooks'

export const settingsSchema = z.object({
  provider: z.enum(['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']),
  model: z.string().max(200),
  effort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']).nullable(),
  serviceTier: z.enum(['standard', 'fast']).default('standard'),
  access: z.enum(['edits', 'auto', 'full']),
  autoFallback: z.boolean(),
  /** Unset follows the global auto-resume setting. */
  autoResume: z.boolean().optional(),
})
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const instant = z
  .string()
  .refine(
    (s) => /(?:Z|[+-]\d\d:\d\d)$/.test(s) && DateTime.fromISO(s).isValid,
    'Use an ISO timestamp with an explicit offset',
  )
const webhookPath = z.string().max(200).refine(isWebhookPath, 'Use a path like body.action or headers.x-github-event')
const filterText = z.string().max(300)
const webhookRuleSchema = z.object({
  kind: z.literal('webhook'),
  source: z.enum(['github', 'gitlab', 'sentry', 'generic']),
  filters: z
    .array(
      z.discriminatedUnion('op', [
        z.object({ path: webhookPath, op: z.enum(['equals', 'notEquals', 'startsWith']), value: filterText }),
        z.object({ path: webhookPath, op: z.literal('in'), value: z.array(filterText.min(1)).min(1).max(50) }),
        z.object({ path: webhookPath, op: z.literal('exists') }),
      ]),
    )
    .max(MAX_WEBHOOK_FILTERS),
  signature: z
    .discriminatedUnion('kind', [
      z.object({
        kind: z.literal('hmac'),
        header: z.string().trim().toLowerCase().min(1).max(100),
        encoding: z.enum(['hex', 'base64']),
        prefix: z.string().max(40),
      }),
      z.object({ kind: z.literal('token'), header: z.string().trim().toLowerCase().min(1).max(100) }),
    ])
    .nullable(),
  replayKey: z.string().max(300).nullable(),
  coalesceKey: z.string().max(300).nullable(),
  coalesceSeconds: z.number().int().min(10).max(3600).default(120),
  fields: z.array(webhookPath).max(40),
})
const forgeRuleSchema = z.object({
  kind: z.literal('forge'),
  event: z.enum(['issue-opened', 'pull-request-opened']),
  labels: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  skipOwn: z.boolean().default(false),
  skipDrafts: z.boolean().default(true),
})
const connectorRuleSchema = z.object({
  kind: z.literal('connector'),
  event: z.enum(['issue-assigned', 'review-requested', 'mail-received', 'meeting-soon', 'slack-reaction']),
  match: z.string().trim().max(200).optional(),
  minutesBefore: z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .optional(),
  emoji: z
    .string()
    .trim()
    .regex(/^[a-z0-9_+'-]{1,100}$/, 'Use the emoji name without colons, such as eyes')
    .optional(),
  tracker: z
    .string()
    // `connector:<id>` named a plugin's issue source; routines saved with one still save, and match no issue.
    .regex(/^(jira|linear|github|gitlab|connector:[a-z][a-z0-9-]{0,39})$/, 'Use jira, linear, github or gitlab')
    .optional(),
})
/** A branch name as Git allows one: no spaces, control characters or the characters Git reserves. */
const branchName = z
  .string()
  .trim()
  .min(1)
  .max(250)
  // eslint-disable-next-line no-control-regex -- control characters are what this refuses
  .refine((name) => !/[\s\x00-\x1f~^:?*[\\]|\.\.|@\{/.test(name), 'Use a branch name as Git writes it')
const checksRuleSchema = z.object({
  kind: z.literal('checks'),
  targets: z
    .array(z.object({ repo: z.string().trim().min(1).max(200), branch: branchName.nullable() }))
    .max(MAX_CHECK_TARGETS)
    .default([]),
  myPullRequests: z.boolean().default(true),
})
export const ruleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('once'), at: instant }),
  z.object({ kind: z.literal('daily'), time }),
  z.object({ kind: z.literal('weekly'), time, weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7) }),
  z.object({ kind: z.literal('monthly'), time, day: z.number().int().min(1).max(31) }),
  z.object({ kind: z.literal('interval'), minutes: z.number().int().min(5).max(525600), anchor: instant }),
  timingRuleSchema,
  webhookRuleSchema,
  forgeRuleSchema,
  connectorRuleSchema,
  checksRuleSchema,
])
/** A check's command is the person's own shell text, run as written. */
const stepSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ask'), prompt: z.string().trim().min(1).max(100000) }),
  z.object({ kind: z.literal('check'), command: z.string().trim().min(1).max(2000) }),
  z.object({ kind: z.literal('approve'), question: z.string().trim().min(1).max(2000) }),
])
export const routineProjectId = z.string().min(1).max(100)
export const routineSchema = z.object({
  name: z.string().trim().min(1).max(200),
  prompt: z.string().trim().max(100000).default(''),
  message: z.string().trim().max(4000).optional(),
  deliver: z
    .object({
      channel: z.enum(CHANNEL_KINDS),
      chatId: z.string().max(100),
      kind: z.enum(['group', 'direct']),
      name: z.string().trim().min(1).max(200),
    })
    .refine(isChatId, { path: ['chatId'], message: 'That is not a chat id of this app. routine_list names them.' })
    .optional(),
  projectId: routineProjectId.default(NO_PROJECT),
  workspaceId: z.string().max(100).nullable().optional(),
  sourceTaskId: z.string().max(100).nullable().optional(),
  targetTaskId: z.string().max(100).nullable().optional(),
  answerTaskId: z.string().max(100).nullable().optional(),
  timezone: z
    .string()
    .refine((zone) => DateTime.now().setZone(zone).isValid, 'Unknown timezone')
    .default(systemTimezone),
  rule: ruleSchema,
  missedPolicy: z.enum(['latest', 'skip']).default('latest'),
  settings: settingsSchema,
  steps: z.array(stepSchema).max(MAX_ROUTINE_STEPS).optional(),
  readOnly: z.boolean().optional(),
  thread: z.enum(['auto', 'new']).optional(),
  alsoOn: z.array(forgeRuleSchema).max(2).optional(),
  identityId: z.string().min(1).max(100).optional(),
  limit: z
    .object({
      usd: z.number().min(0.01).max(100000).optional(),
      planPercent: z.number().min(0.1).max(100).optional(),
    })
    .optional(),
  standbyHostId: z.string().min(1).max(100).nullable().optional(),
  once: z
    .boolean()
    .optional()
    .describe(
      'true for a one-shot wait on an event rule: the first matching event or the deadline, whichever comes first, runs it once in the thread that asked, and then it deletes itself.',
    ),
  by: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .optional()
    .describe(
      'With once: the deadline, an ISO time with an offset or a span such as "in 3 days" (7 days when left out, 90 at most).',
    ),
})

/**
 * A routine as it travels to its standby or to the host it moves to: its definition, run state and term, never a
 * secret. Thread, checkout and project ids mean nothing on another host, so the project goes by name.
 */
const forgeSeenSchema = z
  .object({
    event: z.enum(['issue-opened', 'pull-request-opened']),
    since: z.number().int(),
    repos: z.record(z.string().max(200), z.number().int()),
  })
  .refine((seen) => Object.keys(seen.repos).length <= 200, 'Too many repositories')
const checksSeenSchema = z.object({
  since: z.number().int(),
  runs: z.array(z.string().max(300)).max(500),
})
export const routineTransferSchema = z.object({
  id: z.string().min(1).max(100),
  term: z.number().int().min(0).max(1_000_000_000),
  state: z.enum(['active', 'paused', 'completed']),
  nextRunAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  routine: routineSchema.omit({
    projectId: true,
    workspaceId: true,
    sourceTaskId: true,
    targetTaskId: true,
    answerTaskId: true,
  }),
  projectName: z.string().min(1).max(200).nullable(),
  /** The due time of the newest run that started, so the host taking over neither repeats nor drops it. */
  lastStartedDueAt: z.number().int().nullable(),
  forgeSeen: forgeSeenSchema.optional(),
  /** What each extra trigger already saw, so a routine on several events neither repeats nor skips one. */
  forgeSeenAlso: z.partialRecord(z.enum(['issue-opened', 'pull-request-opened']), forgeSeenSchema).optional(),
  /** The CI runs a "Check failed" routine already handled, so the host taking over does not start them again. */
  checksSeen: checksSeenSchema.optional(),
})
export type RoutineTransfer = z.infer<typeof routineTransferSchema>

/**
 * Whether routine_list keeps a routine: `query` in its name, prompt or message, one of `projectIds`, and active when
 * `enabled` is true or paused or finished when it is false.
 */
export function routineMatches(
  routine: Routine,
  { query, projectIds, enabled }: { query?: string; projectIds?: ReadonlySet<string>; enabled?: boolean },
): boolean {
  const words = query?.toLowerCase()
  return (
    (!words ||
      [routine.name, routine.prompt, routine.message ?? ''].some((text) => text.toLowerCase().includes(words))) &&
    (!projectIds || projectIds.has(routine.projectId)) &&
    (enabled === undefined || (routine.state === 'active') === enabled)
  )
}

/** Calendar rules preserve wall-clock time. DST gaps shift forward; folds use the earlier instant.
 * Monthly dates absent from a month are skipped, rather than silently moved to another day. */
export function nextOccurrence(rule: RoutineRule, timezone: string, after: number): number | null {
  if (untimedRule(rule)) return null
  if (rule.kind === 'timing') return nextTiming(rule, timezone, after)
  if (rule.kind === 'once') {
    const at = DateTime.fromISO(rule.at).toMillis()
    return at > after ? at : null
  }
  if (rule.kind === 'interval') {
    const anchor = DateTime.fromISO(rule.anchor).toMillis(),
      step = rule.minutes * 60000
    return anchor + Math.max(0, Math.floor((after - anchor) / step) + 1) * step
  }
  const base = DateTime.fromMillis(after, { zone: timezone }).startOf('day')
  const [hour, minute] = rule.time.split(':').map(Number)
  for (let offset = 0; offset < 366 * 5; offset++) {
    const day = base.plus({ days: offset })
    if (rule.kind === 'weekly' && !rule.weekdays.includes(day.weekday)) continue
    if (rule.kind === 'monthly' && day.day !== rule.day) continue
    let candidate = day.set({ hour, minute, second: 0, millisecond: 0 })
    const folds = candidate.getPossibleOffsets()
    if (folds.length > 1) candidate = folds.sort((a, b) => a.toMillis() - b.toMillis())[0]!
    if (candidate.toMillis() > after) return candidate.toMillis()
  }
  return null
}
/** The latest occurrence from `due`, the first one not yet run, up to `now`: downtime coalesces into one run. */
function latestOccurrence(rule: RoutineRule, timezone: string, due: number, now: number): number {
  let latest = due
  if (rule.kind === 'interval')
    return latest + Math.floor((now - latest) / (rule.minutes * 60000)) * rule.minutes * 60000
  if (rule.kind === 'once') return latest
  const start = DateTime.fromMillis(now, { zone: timezone })
    .minus({ months: rule.kind === 'monthly' ? 2 : 0, days: rule.kind === 'monthly' ? 0 : 8 })
    .toMillis()
  let candidate = nextOccurrence(rule, timezone, Math.max(due - 1, start))
  while (candidate !== null && candidate <= now) {
    latest = candidate
    candidate = nextOccurrence(rule, timezone, candidate)
  }
  return latest
}
/**
 * The occurrences from `due` up to (not including) `latest` that a host which was off or asleep never ran: only the
 * latest runs, and these are counted so the gap is on the record. Counting stops at `cap`.
 */
export function skippedOccurrences(
  rule: RoutineRule,
  timezone: string,
  due: number,
  latest: number,
  cap = 1000,
): number {
  if (latest <= due) return 0
  if (rule.kind === 'interval') return Math.min(cap, Math.round((latest - due) / (rule.minutes * 60000)))
  if (rule.kind === 'once') return 0
  let count = 1
  let candidate = nextOccurrence(rule, timezone, due)
  while (candidate !== null && candidate < latest && count < cap) {
    count++
    candidate = nextOccurrence(rule, timezone, candidate)
  }
  return count
}
export function previewOccurrences(rule: RoutineRule, timezone: string, after: number, count = 5): number[] {
  const result: number[] = []
  for (let i = 0; i < count; i++) {
    const at = nextOccurrence(rule, timezone, after)
    if (at === null) break
    result.push(at)
    after = at
  }
  return result
}
interface RoutineRow {
  id: string
  data: string
  state: Routine['state']
  next_run_at: number | null
  created_at: number
}
/** What `data` holds beyond the routine itself: a webhook routine's address token and signing secret. */
interface StoredWebhook {
  webhookToken?: string
  webhookSecret?: string | null
  /** A GitHub repository webhook Ramu created for this routine, kept current when the address changes. */
  githubHook?: import('../workspace/forge/github').RepoHook & { repoId: string }
  /** A new issue or pull request routine's place in each repository; see `ForgeSeen`. */
  forgeSeen?: ForgeSeen
  /** The same, for each event in `alsoOn`. */
  forgeSeenAlso?: Partial<Record<ForgeEvent, ForgeSeen>>
  /** A connector routine's place; see `ConnectorSeen`. */
  connectorSeen?: ConnectorSeen
  /** A "Check failed" routine's place; see `ChecksSeen`. */
  checksSeen?: ChecksSeen
  /** The person chose where the results go, so the offer to send them to a chat app is not made again. */
  chatOfferAnswered?: true
  /** The archiving of its thread that paused it, and the waiting runs that archiving dropped. */
  archivedWith?: { taskId: string; at: number; queued: string[] }
  /** How its last look at CI went, shown on its page. */
  checkStatus?: CheckTriggerStatus
}
/**
 * The CI runs a "Check failed" routine has handled, as `owner/repo#run`. Runs that finished before `since` (when the
 * rule was saved or the routine resumed) never start a run; each failed run after it starts one, also across restarts.
 * A run the CI host never ran is not kept, so a rerun that then fails for real still starts one.
 */
export interface ChecksSeen {
  since: number
  runs: string[]
}
/** One failed CI run, as the host's look at a branch hands it over. */
export interface CheckFailure {
  repo: string
  host: ForgeService
  branch: string
  run: { id: string; name: string; sha: string; url: string | null }
  /** The jobs that failed on their own work; empty when the host named none. */
  failedJobs: string[]
  /** The end of each failed job's log, already bounded by the host's reader. */
  logs: string[]
}
/** Handled runs a "Check failed" routine remembers; the oldest drop off first. */
const MAX_SEEN_RUNS = 500
/** How much of the failed jobs' logs a run's prompt carries. */
const CHECK_LOG_CHARS = 8000
/**
 * What a connector routine has already seen, by each item's key. The first look after saving or resuming only takes
 * note of what is there, so only items that appear after it start runs.
 */
interface ConnectorSeen {
  event: ConnectorEvent
  primed: boolean
  keys: string[]
  /**
   * The accounts already looked at once, so an account connected later (a second mailbox) is taken note of first
   * instead of starting a run for everything already in it. Absent on a place saved before any account was named.
   */
  sources?: string[]
}
/** One thing a connector reported, as the watcher hands it over: a stable key, a line for the log and what the agent reads. */
export interface ConnectorItem {
  key: string
  summary: string
  fields: Record<string, unknown>
  /** The account it came from, one of its read's `sources`; absent for a service with one account. */
  source?: string
}
/** One look at a connector: what it lists now and, when it reads several accounts, each account it read. */
export interface ConnectorRead {
  items: ConnectorItem[]
  sources?: string[]
}
/** Keys a connector routine remembers; the oldest drop off, and the delivery log still stops a repeat of a recent one. */
const MAX_SEEN_KEYS = 500
/**
 * How far a new issue or pull request routine has read. Items opened before `since` (when the rule was saved or the
 * routine resumed) never start runs; after the first look, `repos` keeps the highest number seen per `owner/repo`, so
 * an item starts at most one run, also across restarts.
 */
export interface ForgeSeen {
  event: ForgeEvent
  since: number
  repos: Record<string, number>
}
/** The secret never leaves the host this way; `routines.webhook` hands it out to someone setting up the sender. */
const mapRoutine = (r: RoutineRow): Routine => {
  const {
    webhookToken,
    webhookSecret,
    githubHook,
    forgeSeen: _forgeSeen,
    forgeSeenAlso: _forgeSeenAlso,
    connectorSeen: _connectorSeen,
    checksSeen: _checksSeen,
    archivedWith: _archivedWith,
    ...data
  } = JSON.parse(r.data) as RoutineInput & StoredWebhook
  return {
    ...data,
    ...(webhookToken
      ? {
          webhook: {
            hasSecret: Boolean(webhookSecret),
            ...(githubHook ? { github: `${githubHook.owner}/${githubHook.repo}` } : {}),
          },
        }
      : {}),
    id: r.id,
    state: r.state,
    nextRunAt: r.next_run_at,
    createdAt: r.created_at,
  } as Routine
}
const newToken = () => randomBytes(24).toString('base64url')
const newSecret = () => randomBytes(32).toString('hex')

/** What a webhook-started run says, kept until the run's thread starts. */
interface RunPrompt {
  prompt: string
  title: string
  coalesceKey: string | null
  queuedAt: number
  /** Set on a wait's run: `day` is the deadline when that came first, and absent when the event did. */
  wait?: { day?: string }
}
/**
 * What a wait's run says in its thread: which came first, the event or the deadline, and a line for the person in the
 * words the agent gave (its message), with the routine's own prompt after.
 */
function waitPrompt(s: Routine, day: string | null): string {
  const lead = day
    ? `The wait "${s.name}" is over: ${day} came and it has not happened. Tell the person in one short line, such as "Friday came and the PR hasn't merged".`
    : `The wait "${s.name}" is over: it happened. Tell the person in one short line, such as "${s.message ?? 'The PR merged'}".`
  if (!s.prompt) return lead
  return day
    ? `${lead}\n\nWhat the wait was to do once it happened, for reference: ${s.prompt}`
    : `${lead}\n\n${s.prompt}`
}
/** The card a run's message shows in its thread: a wait says which came first. */
function runCard(
  s: Routine,
  queued: RunPrompt | null,
  title: string,
): { title: string; values: Record<string, string>; routine: { id: string; name: string } } {
  // Named with its routine, so the transcript shows the routine as the message's sender.
  const routine = { id: s.id, name: s.name }
  if (!queued?.wait) return { title, values: { 0: s.name }, routine }
  return queued.wait.day
    ? { title: 'Not by {1}: {0}', values: { 0: s.name, 1: queued.wait.day }, routine }
    : { title: 'It happened: {0}', values: { 0: s.name }, routine }
}
interface StoredDelivery extends WebhookDelivery {
  replayKey: string | null
}
/** Enough history to see what has been arriving; older deliveries drop off. */
const MAX_LOGGED_DELIVERIES = 50
/** Runs waiting behind a running one; beyond this a burst records deliveries but queues nothing more. */
const MAX_WAITING_RUNS = 5
/** How long a replay key is remembered: senders retry for hours, not days. */
const REPLAY_WINDOW_MS = 24 * 60 * 60_000
/** This many failed runs in a row pause a routine, so a broken task stops spending runs and tokens until someone looks. */
export const MAX_CONSECUTIVE_FAILURES = 3
/** A routine whose results nobody opened for this long pauses, instead of running for months unread. */
export const UNREAD_PAUSE_MS = 14 * 24 * 60 * 60_000
/** How much of an issue's or pull request's description reaches the prompt. */
const FORGE_BODY_CHARS = 4000
const RUN_COLUMNS =
  'id, routine_id AS routineId, due_at AS dueAt, task_id AS taskId, session_id AS sessionId, status, attempts, retry_at AS retryAt, error, created_at AS createdAt, term'

const logKey = (routineId: string) => `webhook-log:${routineId}`
const promptKey = (runId: string) => `routine-run-prompt:${runId}`
/** What a run was about (a webhook's subject, a new issue), so the next run on the same subject continues its thread. */
const subjectKey = (runId: string) => `routine-run-subject:${runId}`
/** Which trigger started a run: a webhook or an event; a run without one came from the clock or Run now. */
const triggerKey = (runId: string) => `routine-run-trigger:${runId}`
/** Set while a run goes on whose routine's own message already reached the person at its time. */
const toldKey = (runId: string) => `routine-run-told:${runId}`
const stepsKey = (runId: string) => `routine-run-steps:${runId}`
/** The time a heads-up posted to a chat is about. */
const postKey = (runId: string) => `routine-run-post:${runId}`
/** How long a chat post waits for the chat app to connect, such as just after the host wakes. */
const POST_RETRY_MS = [1, 2, 4, 8].map((minutes) => minutes * 60_000)
/** The run lists read each run's steps beside it, so the list shows which step a run is on. */
const RUNS_WITH_STEPS = `SELECT ${RUN_COLUMNS}, app_state.value AS stepState, trigger_state.value AS triggerState FROM routine_runs LEFT JOIN app_state ON app_state.key = 'routine-run-steps:' || routine_runs.id LEFT JOIN app_state AS trigger_state ON trigger_state.key = 'routine-run-trigger:' || routine_runs.id`

/** A run's place in its login's weekly usage window, so its share of the plan counts against the routine's limit. */
interface RunPlanUse {
  provider: AgentProvider
  accountId?: string
  /** The window's used percent as the run started. */
  start: number
  /** Points of the window the run used, set once it ended. */
  used?: number
}
const planKey = (runId: string) => `routine-run-plan:${runId}`
/** What a routine's runs used, read from the host's cost report and the logins' usage readings. */
export interface RoutineMeter {
  /** Estimated dollars, at API prices, that these threads used since `since`. */
  usd(sessionIds: string[], since: number): number
  /** Whether the login pays per token. */
  billed(provider: AgentProvider, accountId?: string): boolean
  /** The login's weekly window's used percent now, or null when the provider reports none. */
  planPercent(provider: AgentProvider, accountId?: string): number | null
}
/** Where a run of a routine with steps is, kept in app_state so a restart picks the run up where it was. */
interface RunSteps {
  /** The steps as they were when the run started; an edit applies from the next run. */
  steps: RoutineStep[]
  /** 0 is the prompt, and `n` is `steps[n - 1]`. */
  at: number
  /**
   * `agent`: the thread's agent works on step `at`, or on fixing its check. `ended`: that turn had ended when the
   * service restarted. `check`: Ramu runs the step's command. `approval`: the run waits for the answer to `requestId`.
   */
  phase: 'agent' | 'ended' | 'check' | 'approval'
  /** How many times the failed check went back to the agent. */
  fixes: number
  requestId?: string
}
/** A failed check goes back to the agent this many times before the run fails. */
export const MAX_CHECK_FIXES = 2
/** What of a check's output the agent and the run's error keep: its end, where test runners put the summary. */
const CHECK_OUTPUT = 4000
/** A run in a thread of its own whose final answer goes to the chat app conversation that asked, kept until it is sent. */
interface PendingAnswer {
  taskId: string
  name: string
  /** Null until the run's thread has started. */
  sessionId: string | null
  /** The thread's latest event as the run's prompt went in: only what it says after that answers the run. */
  after: number
  attempts: number
  retryAt: number
  /** When it was first ready to send, once its chat app could not take it. */
  since?: number
  /** The conversation was told that the run failed. Its answer still goes there once the thread goes on and ends well. */
  failed?: true
}
const answerKey = (runId: string) => `routine-run-answer:${runId}`
/** How long an answer waits for its chat app to connect before it is left to be read in Ramu. */
const ANSWER_WAIT_MS = 24 * 60 * 60_000
/** What a run has for the conversation that asked: a message as written, a thread's last words, or why it failed. */
export type RoutineAnswer =
  { text: string } | { sessionId: string; after: number } | { failed: string; error: string | null }
/** A message for a chat: no thread, no model call, and nothing in Needs you. */
const postsMessage = (s: Routine) => !!s.deliver || (!!s.answerTaskId && !s.prompt && !s.once)
/** Why a routine paused whose thread or project went away. */
const named = (title: string | null) => (title ? ` “${clipText(title, 80)}”` : '')
const archivedReason = (chat: boolean, title: string | null) =>
  `Its ${chat ? 'project' : 'thread'}${named(title)} is archived. Unarchive it, or edit the routine to choose another place.`
const deletedReason = (title: string | null) =>
  `The project or thread it sends into${named(title)} was deleted. Edit the routine to choose another place.`
/** What a run that was waiting says once its routine is paused. */
const PAUSED_RUN = 'Routine paused'
/** What archiving a thread ended, kept until it is unarchived so that Undo brings it back. */
interface ArchivedRoutines {
  at: number
  waits: RoutineRow[]
}
const archivedKey = (taskId: string) => `archived-routines:${taskId}`
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const clipTail = (text: string, max: number) => (text.length <= max ? text : `…${text.slice(-max)}`)

function stepOf(state: RunSteps): NonNullable<RoutineRun['step']> {
  return {
    at: state.at + 1,
    count: state.steps.length + 1,
    kind: state.at === 0 ? 'prompt' : (state.steps[state.at - 1]?.kind ?? 'prompt'),
  }
}
type RunRow = RoutineRun & { stepState: string | null; triggerState: string | null }
const withStep = ({ stepState, triggerState, ...run }: RunRow): RoutineRun => ({
  ...run,
  ...(stepState ? { step: stepOf(JSON.parse(stepState) as RunSteps) } : {}),
  ...(triggerState ? { trigger: JSON.parse(triggerState) as string } : {}),
})

export class RoutineService {
  /** Where runs wait while the host is under pressure; each starts by itself when there is room. */
  admission?: Pick<AdmissionQueue, 'enter'>
  /** A run that waited for room starts now, or at the next tick when one is under way. */
  private roomFor(run: RoutineRun, taskId: string): boolean {
    // A run in a chat answers the person there, which never waits for room.
    if (!this.admission || isConversationThread(this.db, taskId)) return true
    const stillQueued = () =>
      !!this.db.prepare("SELECT 1 FROM routine_runs WHERE id=? AND status='queued'").get(run.id) &&
      this.threadExists(taskId)
    return this.admission.enter(taskId, () => setTimeout(() => void this.tick().catch(() => {}), 50), stillQueued)
  }
  /** The host's addresses a sender could reach, set by the server once its routes are known. */
  webhookBases: () => { url: string; via: string }[] = () => []
  private ticking = false
  private destinations: string | null = null
  /** A routine paused because its chat or thread is gone; the host tells the person. */
  targetLost: (routine: Routine) => void = () => {}
  /** Opens a thread marked done again, so a scheduled message starts a turn there instead of waiting unseen. */
  reopen: (taskId: string) => void = (taskId) => void this.workspace.setDone(taskId, false)
  private stopping = false
  /** Checks running now, by run; a check cut off by a stop runs again after the restart. */
  private readonly checking = new Map<string, AbortController>()
  async stop(): Promise<void> {
    this.stopping = true
    for (const controller of this.checking.values()) controller.abort()
    while (this.ticking || this.checking.size) await new Promise((resolve) => setTimeout(resolve, 25))
  }
  constructor(
    private readonly db: Db,
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly changed: () => void,
    /** A run gave up (three failed starts) before any thread existed, so no thread event can announce it. Called once per run. */
    private readonly startFailed?: (run: RoutineRun) => void,
  ) {}
  /**
   * Delivers a routine's message to the person, at its time or as a heads-up before it, with no model call. The run
   * still goes ahead when it has a prompt, and the message goes out even when that run fails.
   */
  remind: (routine: Routine, reminder: { occurrence: number; headsUp: number | null }) => void = () => {}
  /**
   * A wait ended where the person should see it in **Needs you**: its deadline came first (`day`), or its event came
   * and there is no thread to tell. The routine is deleted right after, so there is nothing to mark done or snooze.
   */
  waitEnded: (routine: Routine, ended: { day: string | null }) => void = () => {}

  /**
   * A run came to its end in its thread, once per run: after its last step, with its helpers and awaited commands
   * settled, and never for a later turn there. `reminded` says its routine's own message already told the person.
   */
  runEnded: (ended: {
    runId: string
    routineId: string
    sessionId: string
    outcome: 'done' | 'failed'
    reminded: boolean
  }) => void = () => {}

  /** The next moment something is due: a time, or a heads-up or snoozed message before it. */
  private nextDue(
    s: Pick<RoutineInput, 'rule' | 'timezone' | 'once' | 'by'> & { snoozedUntil?: number },
    after: number,
  ) {
    // A wait is due at its deadline even once that has passed (it was paused, or the host was off), so it still ends.
    if (s.once && s.by) return Date.parse(s.by)
    const due =
      s.rule.kind === 'timing'
        ? (nextTimingEvent(s.rule, s.timezone, after)?.at ?? null)
        : nextOccurrence(s.rule, s.timezone, after)
    const snooze = s.snoozedUntil && s.snoozedUntil > after ? s.snoozedUntil : null
    return snooze !== null && (due === null || snooze < due) ? snooze : due
  }
  /** What is due at `at`: a heads-up before a time, a snoozed message, or the time itself (`null`). */
  private dueKind(
    s: Routine,
    at: number,
  ): { kind: 'heads-up'; occurrence: number; minutes: number } | { kind: 'snooze' } | null {
    if (s.snoozedUntil === at) return { kind: 'snooze' }
    if (s.rule.kind !== 'timing') return null
    const event = nextTimingEvent(s.rule, s.timezone, at - 1)
    return event && event.at === at && event.headsUp !== null
      ? { kind: 'heads-up', occurrence: event.occurrence, minutes: event.headsUp }
      : null
  }
  /**
   * The person marked a reminder done: one that repeats until done ends, and the message waiting in **Needs you** is
   * dealt with. Other repeating routines carry on.
   */
  markDone(id: string): Routine {
    const s = this.get(id)
    this.patchData(id, { snoozedUntil: undefined })
    const untilDone = s.rule.kind === 'timing' && s.rule.untilDone
    if (untilDone || s.nextRunAt === null)
      this.db.prepare("UPDATE routines SET state='completed', next_run_at=NULL WHERE id=?").run(id)
    else
      this.db
        .prepare('UPDATE routines SET next_run_at=? WHERE id=?')
        .run(this.nextDue({ ...s, snoozedUntil: undefined }, Date.now()), id)
    this.changed()
    return this.get(id)
  }
  /** Sends a routine's message again at `until`, without moving its other times. */
  snooze(id: string, until: number, now = Date.now()): Routine {
    const s = this.get(id)
    if (!s.message) throw new Error('Only a routine with a message can be snoozed.')
    if (until <= now) throw new Error('Snooze until a later time.')
    this.patchData(id, { snoozedUntil: until })
    const next = this.nextDue({ ...s, snoozedUntil: until }, now)
    this.db
      .prepare(
        "UPDATE routines SET next_run_at=?, state=CASE WHEN state='completed' THEN 'active' ELSE state END WHERE id=?",
      )
      .run(next, id)
    this.changed()
    return this.get(id)
  }
  /**
   * A routine as an agent says it back: its timing in plain words and its next three times in its own timezone, so a
   * misheard rule is caught at once.
   */
  said(
    s: Routine,
    now = Date.now(),
    here?: string,
  ): Routine & { timing?: string; nextTimes: string[]; arrives: string; spent: RoutineSpend } {
    const times =
      s.rule.kind === 'timing'
        ? upcomingTimings(s.rule, s.timezone, now, 3)
        : previewOccurrences(s.rule, s.timezone, now, 3)
    return {
      ...s,
      ...(s.rule.kind === 'timing'
        ? { timing: describeTiming(s.rule) }
        : s.once
          ? { timing: waitLabel(s, english, 'en-US', now) }
          : {}),
      nextTimes: times.map((at) => DateTime.fromMillis(at, { zone: s.timezone }).toFormat('ccc d LLL yyyy HH:mm')),
      arrives: this.arrives(s, here),
      spent: this.spent(s, now),
    }
  }
  /**
   * Skips only the routine's next time ("skip the next one"), recorded as an exception day of its timing rule; a clock
   * rule becomes the same times as a timing rule to carry it.
   */
  skipNext(id: string, now = Date.now()): Routine {
    const s = this.get(id)
    const rule = asTiming(s.rule, DateTime.fromMillis(now, { zone: s.timezone }).toISO()!)
    if (!rule) throw new Error('Only a routine that runs on a clock can skip one time.')
    const next = nextTiming(rule, s.timezone, now)
    if (next === null) throw new Error('This routine has no next time.')
    const day = DateTime.fromMillis(next, { zone: s.timezone }).toFormat('yyyy-MM-dd')
    const {
      id: _id,
      state: _state,
      nextRunAt: _next,
      createdAt: _created,
      webhook: _webhook,
      snoozedUntil: _snooze,
      pausedReason: _reason,
      failuresAfter: _failures,
      ...input
    } = s
    return this.save({ ...input, rule: { ...rule, exceptDates: [...(rule.exceptDates ?? []), day] } }, id, now)
  }
  /** Moves only a reminder's next time ("just the next one"): that time is skipped and its message comes at `at`. */
  moveNext(id: string, at: number, now = Date.now()): Routine {
    if (!this.get(id).message) throw new Error('Only a routine with a message can move one time.')
    this.skipNext(id, now)
    return this.snooze(id, at, now)
  }
  /**
   * About how often a routine starts in a month and what a run has cost lately, in the units its login is measured in,
   * so the editor can show a monthly estimate beside the limit. A message alone costs nothing.
   */
  estimate(input: RoutineInput, id?: string, now = Date.now()): RoutineEstimate {
    const value = routineSchema.parse(input)
    const horizon = now + 30 * 24 * 60 * 60_000
    let runsPerMonth: number | null = null
    if (!untimedRule(value.rule)) {
      runsPerMonth = 0
      let at: number | null = now
      while (runsPerMonth < 10_000) {
        at =
          value.rule.kind === 'timing'
            ? nextTiming(value.rule, value.timezone, at)
            : nextOccurrence(value.rule, value.timezone, at)
        if (at === null || at > horizon) break
        runsPerMonth++
      }
    }
    const old = id ? this.find(id) : null
    const used = old ? this.usedSince(old, now - 30 * 24 * 60 * 60_000) : null
    return {
      runsPerMonth,
      billed: this.meter.billed(value.settings.provider, input.settings.accountId),
      perRun: used && used.runs ? { usd: used.usd / used.runs, planPercent: used.planPercent / used.runs } : null,
      free: !value.prompt,
    }
  }
  /** The person opened one of the routine's results (a run's thread or its message), so it is still wanted. */
  opened(id: string, now = Date.now()): void {
    if (this.find(id)) this.patchData(id, { seenAt: now })
  }
  /** A thread a routine's run started was opened. */
  openedSession(sessionId: string, now = Date.now()): void {
    const row = this.db
      .prepare('SELECT routine_id AS id FROM routine_runs WHERE session_id=? LIMIT 1')
      .get(sessionId) as { id: string } | undefined
    if (row) this.opened(row.id, now)
  }
  /** The identity a project belongs to, or null; the host sets it from its identities. */
  identityOf: (projectId: string) => string | null = () => null
  private checkIdentity(value: Pick<RoutineInput, 'identityId' | 'projectId'>): void {
    if (!value.identityId || value.projectId === NO_PROJECT) return
    if (this.identityOf(value.projectId) !== value.identityId)
      throw new Error("This routine is limited to another identity than its repository's.")
  }
  /** Reads what routines' threads used; the host sets it from its cost report and usage readings. */
  meter: RoutineMeter = { usd: () => 0, billed: () => false, planPercent: () => null }
  /** Called when a routine paused at its monthly limit, so the person can raise it. */
  limitReached: (routine: Routine) => void = () => {}
  /** What a routine's runs used since the start of this calendar month in its timezone. */
  spent(s: Routine, now = Date.now()): RoutineSpend {
    const { usd, planPercent } = this.usedSince(
      s,
      DateTime.fromMillis(now, { zone: s.timezone }).startOf('month').toMillis(),
    )
    return { usd, planPercent, billed: this.meter.billed(s.settings.provider, s.settings.accountId) }
  }
  /** What a routine's runs used since `since`, and how many of them started a thread. */
  private usedSince(s: Routine, since: number): { usd: number; planPercent: number; runs: number } {
    const runs = this.db
      .prepare('SELECT id, session_id AS sessionId FROM routine_runs WHERE routine_id=? AND created_at>=?')
      .all(s.id, since) as { id: string; sessionId: string | null }[]
    const sessions = runs.flatMap((run) => (run.sessionId ? [run.sessionId] : []))
    let planPercent = 0
    for (const run of runs) {
      const use = this.workspace.getAppState<RunPlanUse | null>(planKey(run.id), null)
      if (!use) continue
      const now = use.used ?? this.planDelta(use)
      planPercent += now
    }
    return {
      usd: sessions.length ? this.meter.usd(sessions, since) : 0,
      planPercent: Math.round(planPercent * 10) / 10,
      runs: sessions.length,
    }
  }
  private planDelta(use: RunPlanUse): number {
    const current = this.meter.planPercent(use.provider, use.accountId)
    // A window that reset during the run reads lower than at the start; what was used before the reset is lost.
    return current === null ? 0 : Math.max(0, current - use.start)
  }
  /** Whether the routine has used its monthly limit. */
  private atLimit(s: Routine, now = Date.now()): boolean {
    if (!s.limit?.usd && !s.limit?.planPercent) return false
    const spent = this.spent(s, now)
    return Boolean(
      (s.limit.usd && spent.usd >= s.limit.usd) || (s.limit.planPercent && spent.planPercent >= s.limit.planPercent),
    )
  }
  private pauseAtLimit(s: Routine): void {
    if (this.get(s.id).state === 'active') this.pause(s.id, true)
    this.patchData(s.id, { pausedReason: 'Paused at its monthly limit. Raise the limit or wait for next month.' })
    this.changed()
    try {
      this.limitReached(this.get(s.id))
    } catch {}
  }
  /** Notes where the run's plan window stood as it started, so its share can be counted when it ends. */
  private startPlanUse(runId: string, s: Routine): void {
    const start = this.meter.planPercent(s.settings.provider, s.settings.accountId)
    if (start !== null)
      this.workspace.setAppState(planKey(runId), {
        provider: s.settings.provider,
        accountId: s.settings.accountId,
        start,
      } satisfies RunPlanUse)
  }
  private endPlanUse(runId: string): void {
    const use = this.workspace.getAppState<RunPlanUse | null>(planKey(runId), null)
    if (use && use.used === undefined) this.workspace.setAppState(planKey(runId), { ...use, used: this.planDelta(use) })
  }
  /** Posts a routine's message to its chat; the host sends it through the linked chat app. */
  post: (target: ChatTarget, text: string) => Promise<void> = async () => {
    throw new Error('This host has no chat apps.')
  }
  /** Queues a heads-up or snoozed message for the chat as a run of its own, so one that fails is seen. */
  private queuePost(s: Routine, due: number, occurrence: number | null): void {
    const run = this.enqueue(s.id, due)
    if (occurrence !== null) this.workspace.setAppState(postKey(run.id), occurrence)
  }
  private async postRun(s: Routine, run: RoutineRun, now: number): Promise<void> {
    const occurrence = this.workspace.getAppState<number | null>(postKey(run.id), null)
    const text =
      occurrence === null
        ? s.message!
        : `${s.message} (${DateTime.fromMillis(occurrence, { zone: s.timezone }).toFormat('ccc d LLL, HH:mm')})`
    const attempts = run.attempts + 1
    // Marked first: a host that stops mid-send must not post it again.
    this.db
      .prepare("UPDATE routine_runs SET status='running', attempts=?, retry_at=NULL, error=NULL WHERE id=?")
      .run(attempts, run.id)
    this.changed()
    try {
      if (s.deliver) await this.post(s.deliver, text)
      else await this.answer(s.answerTaskId!, { text })
      this.setRun(run.id, 'completed')
    } catch (error) {
      const wait = error instanceof ChannelNotReady ? POST_RETRY_MS[attempts - 1] : undefined
      if (wait !== undefined) {
        this.db
          .prepare("UPDATE routine_runs SET status='queued', retry_at=?, error=? WHERE id=?")
          .run(now + wait, messageOf(error), run.id)
        this.changed()
        return
      }
      this.setRun(run.id, 'failed', messageOf(error))
      try {
        this.startFailed?.({ ...run, attempts, status: 'failed', error: messageOf(error) })
      } catch {}
    }
    this.db.prepare('DELETE FROM app_state WHERE key=?').run(postKey(run.id))
  }
  /** Posts what a run has to say in the chat app conversation whose thread is `taskId`, set by the server. */
  answer: (taskId: string, answer: RoutineAnswer) => Promise<void> = () =>
    Promise.reject(new ChannelNotReady('Chat apps are not running.'))
  /** A run's answer could not reach the conversation that asked, so it is only in Ramu. */
  answerLost: (lost: { runId: string; name: string; sessionId: string | null; error: string }) => void = () => {}
  private pendingAnswers(): { runId: string; answer: PendingAnswer }[] {
    const prefix = answerKey('')
    const rows = this.db
      .prepare('SELECT key, value FROM app_state WHERE substr(key, 1, ?) = ?')
      .all(prefix.length, prefix) as { key: string; value: string }[]
    return rows.map((row) => ({
      runId: row.key.slice(prefix.length),
      answer: JSON.parse(row.value) as PendingAnswer,
    }))
  }
  /** The conversation a run in this thread still owes its answer, whose reply there is the notice that it finished. */
  answersTo(sessionId: string): string | null {
    return this.pendingAnswers().find(({ answer }) => answer.sessionId === sessionId)?.answer.taskId ?? null
  }
  private expectAnswer(runId: string, s: Routine): void {
    if (this.workspace.getAppState<PendingAnswer | null>(answerKey(runId), null)) return
    this.workspace.setAppState(answerKey(runId), {
      taskId: s.answerTaskId!,
      name: s.name,
      sessionId: null,
      after: 0,
      attempts: 0,
      retryAt: 0,
    } satisfies PendingAnswer)
  }
  private answerFrom(runId: string, sessionId: string, after: number): void {
    const expected = this.workspace.getAppState<PendingAnswer | null>(answerKey(runId), null)
    if (expected) this.workspace.setAppState(answerKey(runId), { ...expected, sessionId, after })
  }
  private lastSeq(sessionId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id=?')
      .get(sessionId) as { seq: number }
    return row.seq
  }
  /**
   * How a run whose answer is owed came out. A wait deletes itself, and its run with it, once it has started, so that
   * run is read from its thread.
   */
  private answeredRun(runId: string, sessionId: string | null): Pick<RoutineRun, 'status' | 'error'> | null {
    const run = this.db.prepare('SELECT status, error FROM routine_runs WHERE id=?').get(runId) as
      Pick<RoutineRun, 'status' | 'error'> | undefined
    if (run) return run
    if (!sessionId) return null
    try {
      return threadOutcome(this.db, this.agents, sessionId)
    } catch {
      // Its thread was deleted.
      return null
    }
  }
  /** Posts each finished run's final answer once, to the conversation that asked for the routine. */
  private async sendAnswers(now: number): Promise<void> {
    for (const { runId, answer } of this.pendingAnswers()) {
      if (this.stopping) return
      if (now < answer.retryAt) continue
      if (answer.failed && now - (answer.since ?? now) > ANSWER_WAIT_MS) {
        this.db.prepare('DELETE FROM app_state WHERE key=?').run(answerKey(runId))
        continue
      }
      // The run itself stays failed: what its thread does after that is read there.
      const run = this.answeredRun(answer.failed ? '' : runId, answer.sessionId)
      if (answer.failed && run && (run.status !== 'completed' || this.lastSeq(answer.sessionId!) <= answer.after))
        continue
      if (run && ['queued', 'running', 'needs-input'].includes(run.status)) continue
      // Removed first: a host that stops mid-send must not post it again.
      this.db.prepare('DELETE FROM app_state WHERE key=?').run(answerKey(runId))
      const failed = run?.status === 'failed' || (run?.status === 'interrupted' && !!run.error)
      const said: RoutineAnswer | null = failed
        ? { failed: answer.name, error: run.error }
        : run?.status === 'completed' && answer.sessionId
          ? { sessionId: answer.sessionId, after: answer.after }
          : null
      // Skipped, stopped by the person or deleted: there is nothing to tell.
      if (!said) continue
      try {
        await this.answer(answer.taskId, said)
        if (failed && answer.sessionId)
          this.workspace.setAppState(answerKey(runId), {
            ...answer,
            failed: true,
            after: this.lastSeq(answer.sessionId),
            attempts: 0,
            retryAt: 0,
            since: now,
          } satisfies PendingAnswer)
      } catch (error) {
        const since = answer.since ?? now
        if (error instanceof ChannelNotReady && now - since < ANSWER_WAIT_MS)
          this.workspace.setAppState(answerKey(runId), {
            ...answer,
            attempts: answer.attempts + 1,
            retryAt: now + (POST_RETRY_MS[answer.attempts] ?? POST_RETRY_MS.at(-1)!),
            since,
          } satisfies PendingAnswer)
        else
          try {
            this.answerLost({ runId, name: answer.name, sessionId: answer.sessionId, error: messageOf(error) })
          } catch {}
      }
    }
  }
  /** Called when a routine paused itself because nobody opened its results. */
  unreadPaused: (routine: Routine) => void = () => {}
  /** Pauses active routines whose runs have gone unopened for `UNREAD_PAUSE_MS`; a new or resumed one starts counting afresh. */
  private pauseUnread(now: number): void {
    for (const s of this.list()) {
      // A chat reads what is posted to it, so nobody needs to open these results.
      if (s.state !== 'active' || s.deliver || s.answerTaskId || s.destination?.app) continue
      const seen = s.seenAt ?? s.createdAt
      if (now - seen < UNREAD_PAUSE_MS) continue
      const ran = this.db
        .prepare(
          "SELECT 1 FROM routine_runs WHERE routine_id=? AND created_at>? AND status IN ('completed','failed','needs-input') LIMIT 1",
        )
        .get(s.id, seen)
      if (!ran) continue
      this.pause(s.id, true)
      this.patchData(s.id, { pausedReason: 'Paused because nobody opened its results for 14 days.' })
      this.changed()
      try {
        this.unreadPaused(this.get(s.id))
      } catch {}
    }
  }
  private sendMessage(s: Routine, occurrence: number, headsUp: number | null): void {
    if (!s.message) return
    try {
      this.remind(s, { occurrence, headsUp })
    } catch {}
  }

  list(): Routine[] {
    return (this.db.prepare('SELECT * FROM routines ORDER BY created_at DESC').all() as unknown as RoutineRow[]).map(
      (row) => this.described(mapRoutine(row)),
    )
  }
  find(id: string): Routine | null {
    const row = this.db.prepare('SELECT * FROM routines WHERE id = ?').get(id) as unknown as RoutineRow | undefined
    return row ? this.described(mapRoutine(row)) : null
  }
  private described(routine: Routine): Routine {
    const { chatOfferAnswered, ...shown } = routine as Routine & StoredWebhook
    const offer = chatOfferAnswered ? null : this.offeredChat(shown)
    return {
      ...shown,
      ...(shown.targetTaskId ? { destination: this.destination(shown.targetTaskId) } : {}),
      ...(shown.answerTaskId ? { answers: this.destination(shown.answerTaskId) } : {}),
      ...(offer ? { chatOffer: offer } : {}),
    }
  }
  /** Which linked chat app a conversation's own thread belongs to; null for any other thread. */
  chatAppOf: (taskId: string) => ChannelKind | null = () => null
  /** The app of the conversation that asked for work whose results it never got, from before they were sent there. */
  private offeredChat(s: Routine): ChannelKind | null {
    if (s.state !== 'active' || !s.prompt || s.once || !s.sourceTaskId) return null
    if (s.targetTaskId || s.answerTaskId || s.deliver || s.projectId !== NO_PROJECT || s.workspaceId) return null
    return conversationPlace(this.db, s.sourceTaskId) ? this.chatAppOf(s.sourceTaskId) : null
  }
  /** The person's answer to that offer, asked once: from the next run the results go to the conversation, or stay here. */
  answerChatOffer(id: string, accept: boolean): Routine {
    const s = this.get(id)
    if (accept && !s.chatOffer) throw new Error('This routine has no chat to send its results to any more.')
    this.patchData(id, {
      chatOfferAnswered: true,
      // A read-only run needs a thread of its own, so only its answer goes there.
      ...(accept ? (s.readOnly ? { answerTaskId: s.sourceTaskId } : { targetTaskId: s.sourceTaskId }) : {}),
    })
    this.changed()
    return this.get(id)
  }
  /** An agent asked where the results go as it saved the routine, so the person is not asked again. */
  settleChatOffer(id: string): Routine {
    this.patchData(id, { chatOfferAnswered: true })
    return this.get(id)
  }
  /** Where the person finds what a run says, in words for the agent to pass on. `here` is the agent's own thread. */
  private arrives(s: Routine, here?: string): string {
    const conversation = (place: RoutineDestination, taskId: string) =>
      `${place.app ? CHANNEL_APP_NAMES[place.app] : 'a chat app'}, ${taskId === here ? 'in this conversation' : `in the conversation “${place.title ?? 'deleted'}”`}`
    if (s.deliver) return `on ${chatTargetTitle(s.deliver)}`
    if (s.answers)
      return s.prompt
        ? `each run works in its own thread, and its final answer is sent to ${conversation(s.answers, s.answerTaskId!)}`
        : `on ${conversation(s.answers, s.answerTaskId!)}`
    if (s.destination?.app) return `on ${conversation(s.destination, s.targetTaskId!)}`
    if (s.destination) return s.targetTaskId === here ? 'in this thread' : `in “${s.destination.title ?? 'deleted'}”`
    return s.prompt ? 'only in Ramu, in a thread of its own' : 'only in Ramu: a notification and Needs you'
  }
  private destination(taskId: string): RoutineDestination {
    const chat = isConversationThread(this.db, taskId)
    const app = chat ? this.chatAppOf(taskId) : null
    try {
      const task = this.workspace.getTask(taskId)
      return {
        kind: chat ? 'chat' : 'thread',
        title: task.title,
        state: task.status === 'archived' ? 'archived' : task.doneAt ? 'done' : 'open',
        ...(app ? { app } : {}),
      }
    } catch {
      const gone = this.db.prepare('SELECT title FROM deleted_threads WHERE task_id=?').get(taskId) as
        { title: string } | undefined
      return { kind: 'thread', title: gone?.title ?? null, state: 'deleted' }
    }
  }
  /** Tells clients when a destination was renamed, finished, archived or deleted, which no routine change says. */
  private watchDestinations(routines: Routine[]): void {
    const now = JSON.stringify(
      routines.flatMap((s) => (s.destination || s.answers ? [[s.id, s.destination, s.answers]] : [])),
    )
    const changed = this.destinations !== null && this.destinations !== now
    this.destinations = now
    if (changed) this.changed()
  }
  /**
   * A routine whose chat or thread was put away or deleted cannot reach the person there, so it stops and says why
   * instead of retrying. A wait has nothing left to do, so it ends in **Needs you**.
   */
  private stopAtLostTarget(s: Routine, run: RoutineRun): boolean {
    const lost = s.destination
    if (!lost || (lost.state !== 'archived' && lost.state !== 'deleted')) return false
    const reason =
      lost.state === 'archived' ? archivedReason(lost.kind === 'chat', lost.title) : deletedReason(lost.title)
    this.setRun(run.id, 'failed', reason)
    if (s.once) {
      if (!this.workspace.getAppState<RunPrompt | null>(promptKey(run.id), null)?.wait?.day)
        try {
          this.waitEnded(s, { day: null })
        } catch {}
      this.delete(s.id)
    } else {
      this.pause(s.id, true)
      this.patchData(s.id, { pausedReason: reason })
      try {
        this.targetLost(this.get(s.id))
      } catch {}
    }
    this.changed()
    return true
  }
  get(id: string): Routine {
    const routine = this.find(id)
    if (!routine) throw new Error('Unknown routine')
    return routine
  }
  /** Whether a routine that can still run sends into this thread. */
  sendsInto(taskId: string): boolean {
    return !!this.db
      .prepare(
        "SELECT 1 FROM routines WHERE state!='completed' AND ? IN (json_extract(data,'$.targetTaskId'), json_extract(data,'$.answerTaskId')) LIMIT 1",
      )
      .get(taskId)
  }
  /**
   * What depends on these threads, for the question before they are archived or deleted: the active routines and waits
   * that send into them or answer in them, those archiving paused, and how many plain reminders set there still arrive.
   */
  ofThreads(taskIds: string[], now = Date.now()): ThreadRoutines {
    const asked = new Set(taskIds)
    const routines: ThreadRoutine[] = []
    let reminders = 0
    for (const s of this.list()) {
      const by = this.stored(s.id).archivedWith
      const into = s.targetTaskId && asked.has(s.targetTaskId) ? s.targetTaskId : null
      const answers = s.answerTaskId && asked.has(s.answerTaskId) ? s.answerTaskId : null
      const paused = s.state === 'paused' && into !== null && by?.taskId === into
      if (s.state !== 'active' && !paused) continue
      const taskId = into ?? answers
      if (taskId)
        routines.push({
          id: s.id,
          name: s.name,
          taskId,
          nextRunAt: paused || s.once ? null : this.nextRunOf(s, now),
          ...(s.once ? { wait: true } : {}),
          ...(into ? {} : { answers: true }),
          ...(into && s.message ? { messages: true } : {}),
          ...(paused ? { pausedByArchive: true } : {}),
        })
      else if (!s.prompt && !s.deliver && s.sourceTaskId && asked.has(s.sourceTaskId)) reminders++
    }
    return { routines, reminders }
  }
  /** When a routine next runs, which a heads-up or a snoozed message before it does not do. */
  private nextRunOf(s: Routine, now: number): number | null {
    if (s.nextRunAt === null) return null
    const due = this.dueKind(s, s.nextRunAt)
    if (due?.kind === 'heads-up') return due.occurrence
    if (due?.kind !== 'snooze') return s.nextRunAt
    return s.rule.kind === 'timing' ? nextTiming(s.rule, s.timezone, now) : nextOccurrence(s.rule, s.timezone, now)
  }
  /**
   * Pauses what sends into a thread the person archives, having agreed to it, and ends its waits. Each remembers this
   * archiving, so Undo restores exactly that and unarchiving offers to resume no other routine.
   */
  pauseForArchive(taskId: string, title: string, now = Date.now()): void {
    const chat = isConversationThread(this.db, taskId)
    const waits: RoutineRow[] = []
    for (const s of this.activeInto(taskId)) {
      if (s.once) {
        waits.push(this.db.prepare('SELECT * FROM routines WHERE id=?').get(s.id) as unknown as RoutineRow)
        this.delete(s.id)
        continue
      }
      const queued = this.db
        .prepare("SELECT id FROM routine_runs WHERE routine_id=? AND status='queued'")
        .all(s.id) as { id: string }[]
      this.pause(s.id, true)
      this.patchData(s.id, {
        pausedReason: archivedReason(chat, title),
        archivedWith: { taskId, at: now, queued: queued.map((run) => run.id) },
      })
    }
    this.workspace.setAppState(archivedKey(taskId), { at: now, waits } satisfies ArchivedRoutines)
    this.changed()
  }
  /** Takes the latest archiving's pause back as if it had not happened; a routine changed since keeps its change. */
  undoArchivePause(taskId: string): void {
    const kept = this.workspace.getAppState<ArchivedRoutines | null>(archivedKey(taskId), null)
    if (!kept) return
    for (const s of this.pausedWith(taskId)) {
      const { at, queued } = this.stored(s.id).archivedWith!
      if (at !== kept.at) continue
      // Its next time is the one it had, or the one an edit gave it: pausing leaves it in place.
      this.db.prepare("UPDATE routines SET state='active' WHERE id=?").run(s.id)
      this.patchData(s.id, { pausedReason: undefined, archivedWith: undefined })
      for (const id of queued)
        this.db
          .prepare("UPDATE routine_runs SET status='queued', error=NULL WHERE id=? AND status='missed' AND error=?")
          .run(id, PAUSED_RUN)
    }
    for (const wait of kept.waits)
      this.db
        .prepare('INSERT OR IGNORE INTO routines (id,data,state,next_run_at,created_at) VALUES (?,?,?,?,?)')
        .run(wait.id, wait.data, wait.state, wait.next_run_at, wait.created_at)
    this.forgetArchive(taskId)
    this.changed()
  }
  /** The thread is open again, so its archiving can no longer be undone and its waits stay ended. */
  forgetArchive(taskId: string): void {
    this.db.prepare('DELETE FROM app_state WHERE key=?').run(archivedKey(taskId))
  }
  /** The thread was deleted: what sent into it pauses at once and asks for another place, and its waits end. */
  threadDeleted(taskId: string, title: string): void {
    const reason = deletedReason(title)
    for (const s of this.activeInto(taskId)) {
      if (s.once) {
        this.delete(s.id)
        continue
      }
      this.pause(s.id, true)
      this.patchData(s.id, { pausedReason: reason })
      try {
        this.targetLost(this.get(s.id))
      } catch {}
    }
    // Unarchiving is no longer a way back for the ones archiving paused.
    for (const s of this.pausedWith(taskId)) this.patchData(s.id, { pausedReason: reason, archivedWith: undefined })
    this.forgetArchive(taskId)
    this.changed()
  }
  private activeInto(taskId: string): Routine[] {
    return this.list().filter((s) => s.state === 'active' && s.targetTaskId === taskId)
  }
  /** The routines archiving this thread paused, that nobody resumed or sent elsewhere since. */
  private pausedWith(taskId: string): Routine[] {
    return this.list().filter(
      (s) => s.state === 'paused' && s.targetTaskId === taskId && this.stored(s.id).archivedWith?.taskId === taskId,
    )
  }
  /** The names of the routines that can still run and send into this thread. */
  namesInto(taskId: string): string[] {
    const rows = this.db
      .prepare("SELECT data FROM routines WHERE state!='completed' AND json_extract(data,'$.targetTaskId')=?")
      .all(taskId) as { data: string }[]
    return rows.map((row) => (JSON.parse(row.data) as { name: string }).name)
  }
  /** Whether a routine started this agent session; its thread belongs to a run. */
  hasSession(sessionId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM routine_runs WHERE session_id=? LIMIT 1').get(sessionId))
  }
  /** Whether a routine's run is still under way in this session, so a turn that ends there is the run's, not its end. */
  running(sessionId: string): boolean {
    return Boolean(
      this.db
        .prepare("SELECT 1 FROM routine_runs WHERE session_id=? AND status IN ('running','needs-input') LIMIT 1")
        .get(sessionId),
    )
  }
  runs(id?: string): RoutineRun[] {
    return (
      this.db
        .prepare(
          `${RUNS_WITH_STEPS} ${id ? 'WHERE routine_id = ?' : ''} ORDER BY created_at DESC, due_at DESC LIMIT 200`,
        )
        .all(...(id ? [id] : [])) as unknown as RunRow[]
    ).map(withStep)
  }
  /** One routine's runs, newest first, a page at a time: its whole history, not only what the recent list keeps. */
  runsPage(routineId: string, cursor: string | null, limit: number): Page<RoutineRun> {
    const after = readCursor(cursor, 2)
    const rows = this.db
      .prepare(
        `${RUNS_WITH_STEPS} WHERE routine_id = ? ${after ? 'AND (created_at < ? OR (created_at = ? AND id < ?))' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
      )
      .all(
        ...(after ? [routineId, Number(after[0]), Number(after[0]), after[1]!, limit + 1] : [routineId, limit + 1]),
      ) as unknown as RunRow[]
    return pageOf(
      rows.map(withStep),
      limit,
      (run) => [run.createdAt, run.id],
      (run) => run,
    )
  }
  private validate(input: RoutineInput, now = Date.now()): RoutineInput {
    const { steps, ...parsed } = routineSchema.parse(input)
    // An empty list is dropped, so a routine without steps stores the same data as one that never had them.
    const value: RoutineInput = { ...parsed, name: cleanLabel(parsed.name), ...(steps?.length ? { steps } : {}) }
    if (!value.name) throw new Error("A routine's name can't be empty.")
    // A wait that tells a thread needs nothing more: Ramu writes its run's message.
    const waitTellsThread = Boolean(value.once && value.targetTaskId)
    if (!value.prompt && !value.message && !waitTellsThread)
      throw new Error('Give a routine a prompt, a message for the person, or both.')
    if (!value.prompt && (value.steps?.length || (value.targetTaskId && !waitTellsThread)))
      throw new Error('Steps and a target thread need a prompt.')
    if (!value.message) delete value.message
    if (value.deliver && (!value.message || value.prompt || value.once || value.targetTaskId))
      throw new Error('Posting to a chat app needs a routine with a message only: no prompt, wait or target thread.')
    if (!value.readOnly) delete value.readOnly
    if (!value.alsoOn?.length) delete value.alsoOn
    if (value.once) {
      if (!untimedRule(value.rule))
        throw new Error(
          'A wait starts on an event: use a webhook, forge or connector rule. For a set time, use a timing rule.',
        )
      if (value.steps?.length) throw new Error('A wait runs once, without steps.')
      const at = waitDeadline(value.by, now)
      if (at === null) throw new Error('Give by as an ISO time with an offset, or as a span such as "in 3 days".')
      // Stored as a time, so a span such as "in 3 days" does not move on each edit.
      value.by = DateTime.fromMillis(at, { zone: value.timezone }).toISO()!
    } else {
      if (value.by) throw new Error('by is the deadline of a wait: set once to true with it.')
      delete value.once
      delete value.by
    }
    const events = [value.rule, ...(value.alsoOn ?? [])].flatMap((rule) => (rule.kind === 'forge' ? [rule.event] : []))
    if (new Set(events).size !== events.length) throw new Error('Each event can start a routine once.')
    if (value.alsoOn?.length && value.projectId === NO_PROJECT)
      throw new Error('New issue and pull request triggers need a repository on GitHub.')
    if (value.readOnly && value.targetTaskId)
      throw new Error('A read-only routine starts its own threads; it cannot send into an existing one.')
    this.checkIdentity(value)
    if (value.projectId !== NO_PROJECT && !this.workspace.listProjects().some((p) => p.id === value.projectId))
      throw new Error('Unknown repository')
    if (value.workspaceId && this.workspace.getWorktreeWorkspace(value.workspaceId).projectId !== value.projectId)
      throw new Error('Workspace belongs to another repository')
    // Where it was asked for is only a link back: a routine outlives that chat, and stays editable.
    if (value.sourceTaskId && !this.threadExists(value.sourceTaskId)) delete value.sourceTaskId
    // Results go to one place, and only to a conversation that is still in a linked chat app.
    if (
      value.answerTaskId &&
      (value.targetTaskId ||
        value.deliver ||
        (value.once && !value.prompt) ||
        !conversationPlace(this.db, value.answerTaskId))
    )
      delete value.answerTaskId
    if (value.targetTaskId && this.workspace.getTask(value.targetTaskId).projectId !== value.projectId)
      throw new Error('The thread belongs to another repository')
    if (value.rule.kind === 'forge' && value.projectId === NO_PROJECT)
      throw new Error('New issue and pull request triggers need a repository on GitHub.')
    if (value.rule.kind === 'checks' && value.projectId === NO_PROJECT)
      throw new Error('A "Check failed" trigger needs a repository on GitHub, GitLab, Bitbucket or Azure DevOps.')
    return value
  }
  save(input: RoutineInput, id?: string, now = Date.now()): Routine {
    const value = this.validate(input, now),
      old = id ? this.get(id) : null
    // An edit that keeps a wait's deadline keeps it, even once it is close; a new deadline must be ahead and in range.
    if (value.once && value.by !== old?.by) {
      const problem = waitDeadlineProblem(Date.parse(value.by!), now)
      if (problem) throw new Error(problem)
    }
    const at = this.nextDue(value, now)
    const webhook = value.rule.kind === 'webhook'
    if (at === null && !untimedRule(value.rule)) throw new Error('Choose a future execution time')
    // An edit keeps the address senders already have; a secret is made once a signature is chosen.
    const stored = old ? this.stored(old.id) : {}
    // Each event besides the main rule keeps its own place, kept across an edit that keeps the event.
    const also = Object.fromEntries(
      (value.alsoOn ?? []).map((rule) => [
        rule.event,
        stored.forgeSeenAlso?.[rule.event] ?? { event: rule.event, since: now, repos: {} },
      ]),
    ) as StoredWebhook['forgeSeenAlso']
    const keysMain: StoredWebhook = webhook
      ? {
          webhookToken: stored.webhookToken ?? newToken(),
          webhookSecret:
            value.rule.kind === 'webhook' && value.rule.signature ? (stored.webhookSecret ?? newSecret()) : null,
        }
      : value.rule.kind === 'forge'
        ? {
            // An edit that keeps the event keeps its place; a new event starts from now, so older items never run.
            forgeSeen:
              stored.forgeSeen?.event === value.rule.event
                ? stored.forgeSeen
                : { event: value.rule.event, since: now, repos: {} },
          }
        : value.rule.kind === 'connector'
          ? {
              connectorSeen:
                stored.connectorSeen?.event === value.rule.event
                  ? stored.connectorSeen
                  : { event: value.rule.event, primed: false, keys: [] },
            }
          : value.rule.kind === 'checks'
            ? // An edit keeps what was already handled; a new "Check failed" routine starts from now.
              { checksSeen: stored.checksSeen ?? { since: now, runs: [] } }
            : {}
    const keys: StoredWebhook = value.alsoOn?.length ? { ...keysMain, forgeSeenAlso: also } : keysMain
    // An edit may be the fix for what failed, so earlier failures stop counting; a pause and its reason stay until resumed.
    const extras = {
      failuresAfter: this.lastRunMark(),
      // Editing a routine is a sign it is still wanted.
      seenAt: now,
      ...(old?.state === 'paused' && old.pausedReason ? { pausedReason: old.pausedReason } : {}),
      // One that archiving paused still belongs to that archiving, unless the edit sends it elsewhere.
      ...(old?.state === 'paused' && stored.archivedWith?.taskId === value.targetTaskId && stored.archivedWith
        ? { archivedWith: stored.archivedWith }
        : {}),
      // Which host runs the routine is not the editor's to change; a move or takeover does that.
      ...(old?.term ? { term: old.term } : {}),
      ...(old?.movedFrom ? { movedFrom: old.movedFrom } : {}),
      // The offer is made once, and choosing where the results go answers it.
      ...(stored.chatOfferAnswered || value.targetTaskId || value.answerTaskId || value.deliver
        ? { chatOfferAnswered: true }
        : {}),
    }
    const routine: Routine = {
      ...value,
      ...extras,
      id: id ?? randomUUID(),
      state: old?.state === 'paused' ? 'paused' : 'active',
      nextRunAt: at,
      createdAt: old?.createdAt ?? now,
    }
    this.db
      .prepare(
        'INSERT INTO routines VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, state=excluded.state, next_run_at=excluded.next_run_at',
      )
      .run(routine.id, JSON.stringify({ ...value, ...extras, ...keys }), routine.state, at, routine.createdAt)
    // Editing cancels occurrences that have not begun; an already-running chat remains independent.
    if (id)
      this.db
        .prepare(
          "UPDATE routine_runs SET status='missed', error='Routine edited' WHERE routine_id=? AND status='queued'",
        )
        .run(id)
    this.changed()
    return this.get(routine.id)
  }
  private threadExists(taskId: string): boolean {
    try {
      this.workspace.getTask(taskId)
      return true
    } catch {
      return false
    }
  }

  /**
   * A run of a routine set on a thread: its prompt goes into that thread as the person's message, sent now when the
   * thread rests or queued behind its current turn, and the run follows that thread's session.
   */
  /**
   * The thread a run's prompt goes into, or null for a new one: its set thread, or by the shared reuse rule the thread
   * of the routine's last run.
   */
  private threadFor(s: Routine, run: RoutineRun, subject: string | null, now: number): string | null {
    const last = s.targetTaskId
      ? { taskId: s.targetTaskId, runId: null as string | null, sessionId: null as string | null }
      : (this.db
          .prepare(
            'SELECT task_id AS taskId, id AS runId, session_id AS sessionId FROM routine_runs WHERE routine_id=? AND id!=? AND task_id IS NOT NULL ORDER BY created_at DESC, due_at DESC LIMIT 1',
          )
          .get(s.id, run.id) as { taskId: string; runId: string | null; sessionId: string | null } | undefined)
    const candidate = last
      ? threadCandidate(
          this.db,
          this.workspace,
          this.agents,
          last.taskId,
          last.runId ? this.workspace.getAppState<string | null>(subjectKey(last.runId), null) : null,
        )
      : null
    const decision = chooseThread(candidate, {
      choice: s.targetTaskId ? 'same' : (s.thread ?? 'auto'),
      provider: s.settings.provider,
      readOnly: Boolean(s.readOnly),
      subject,
      now,
    })
    if (!decision.reuse && s.targetTaskId) throw new Error('The thread this routine sends to has no agent yet.')
    return decision.reuse ? decision.taskId : null
  }
  private async sendIntoThread(
    run: RoutineRun,
    taskId: string,
    prompt: string,
    card: ReturnType<typeof runCard>,
  ): Promise<void> {
    if (!this.threadExists(taskId)) throw new Error('The thread this routine sends to was deleted.')
    const session = this.agents.list(taskId).findLast((entry) => !entry.parentId)
    if (!session) throw new Error('The thread this routine sends to has no agent yet.')
    this.db.prepare('UPDATE routine_runs SET task_id=? WHERE id=?').run(taskId, run.id)
    if (this.workspace.getTask(taskId).doneAt) this.reopen(taskId)
    this.answerFrom(run.id, session.id, this.lastSeq(session.id))
    await this.agents.submit(session.id, prompt, 'queue', [], undefined, true, {
      kind: 'ramu',
      ...card,
      detail: clipText(prompt, 20_000),
    })
    this.db
      .prepare(
        "UPDATE routine_runs SET session_id=?, status='running', attempts=attempts+1, retry_at=NULL, error=NULL WHERE id=?",
      )
      .run(session.id, run.id)
  }

  /** Runs still marked live whose thread is gone are over: they cannot finish and must not hold the routine. */
  private settleOrphanRuns(routineId: string): void {
    const live = this.db
      .prepare(
        "SELECT id, task_id AS taskId FROM routine_runs WHERE routine_id=? AND status IN ('running','needs-input')",
      )
      .all(routineId) as { id: string; taskId: string | null }[]
    for (const run of live)
      if (run.taskId && !this.threadExists(run.taskId))
        this.db.prepare("UPDATE routine_runs SET status='cancelled', error='Thread deleted' WHERE id=?").run(run.id)
  }

  /** Remembers (or with null forgets) the repository webhook made for a routine. */
  setGithubHook(id: string, hook: StoredWebhook['githubHook'] | null): void {
    this.patchData(id, { githubHook: hook ?? undefined })
    this.changed()
  }
  githubHook(id: string): StoredWebhook['githubHook'] | null {
    return this.stored(id).githubHook ?? null
  }
  private stored(id: string): StoredWebhook {
    const row = this.db.prepare('SELECT data FROM routines WHERE id = ?').get(id) as { data: string } | undefined
    return row ? (JSON.parse(row.data) as StoredWebhook) : {}
  }
  pause(id: string, paused: boolean): Routine {
    const s = this.get(id)
    const at = paused ? s.nextRunAt : this.nextDue(s, Date.now())
    // A webhook or new-item routine has no next time, and resuming makes it listen again rather than complete.
    const untimed = untimedRule(s.rule)
    const state = paused ? 'paused' : at === null && !untimed ? 'completed' : 'active'
    this.db.prepare('UPDATE routines SET state=?, next_run_at=? WHERE id=?').run(state, at, id)
    // A resume starts the failure count again and drops the reason it was paused for.
    if (!paused)
      this.patchData(id, {
        pausedReason: undefined,
        archivedWith: undefined,
        failuresAfter: this.lastRunMark(),
        seenAt: Date.now(),
      })
    // What was opened while paused stays unread, as a webhook routine ignores requests while paused.
    if (!paused && s.rule.kind === 'forge')
      this.patchData(id, { forgeSeen: { event: s.rule.event, since: Date.now(), repos: {} } })
    if (!paused && s.rule.kind === 'connector')
      this.patchData(id, { connectorSeen: { event: s.rule.event, primed: false, keys: [] } })
    // Runs that failed while paused stay unread; the ones already handled stay handled.
    if (!paused && s.rule.kind === 'checks')
      this.patchData(id, { checksSeen: { since: Date.now(), runs: this.stored(id).checksSeen?.runs ?? [] } })
    if (!paused && s.alsoOn?.length)
      this.patchData(id, {
        forgeSeenAlso: Object.fromEntries(
          s.alsoOn.map((rule) => [rule.event, { event: rule.event, since: Date.now(), repos: {} }]),
        ),
      })
    if (paused)
      this.db
        .prepare("UPDATE routine_runs SET status='missed', error=? WHERE routine_id=? AND status='queued'")
        .run(PAUSED_RUN, id)
    this.changed()
    return this.get(id)
  }
  /** A point in the run history: failed runs up to here no longer count towards pausing. */
  private lastRunMark(): number {
    return (this.db.prepare('SELECT COALESCE(MAX(rowid), 0) AS mark FROM routine_runs').get() as { mark: number }).mark
  }
  private patchData(
    id: string,
    patch: Partial<
      Pick<
        Routine,
        | 'pausedReason'
        | 'failuresAfter'
        | 'snoozedUntil'
        | 'seenAt'
        | 'term'
        | 'movedFrom'
        | 'targetTaskId'
        | 'answerTaskId'
      > &
        StoredWebhook
    >,
  ): void {
    const row = this.db.prepare('SELECT data FROM routines WHERE id = ?').get(id) as { data: string } | undefined
    if (row)
      this.db
        .prepare('UPDATE routines SET data=? WHERE id=?')
        .run(JSON.stringify({ ...JSON.parse(row.data), ...patch }), id)
  }
  /** Pauses an active routine once its last runs have all failed; successes break the count, other endings do not add to it. */
  private pauseAfterFailures(routineId: string): void {
    const routine = this.find(routineId)
    if (routine?.state !== 'active') return
    const since = routine.failuresAfter ?? 0
    const recent = this.db
      .prepare(
        "SELECT status, error FROM routine_runs WHERE routine_id=? AND rowid>? AND status IN ('completed','failed') ORDER BY due_at DESC LIMIT ?",
      )
      .all(routineId, since, MAX_CONSECUTIVE_FAILURES) as { status: string; error: string | null }[]
    if (recent.length < MAX_CONSECUTIVE_FAILURES || recent.some((run) => run.status !== 'failed')) return
    this.pause(routineId, true)
    const last = recent[0]!.error ? ` Last error: ${clipText(recent[0]!.error.replace(/\s+/g, ' '), 200)}` : ''
    this.patchData(routineId, {
      pausedReason: `Paused after ${MAX_CONSECUTIVE_FAILURES} failed runs in a row.${last}`,
    })
    this.changed()
  }
  delete(id: string): void {
    this.get(id)
    const runs = this.db.prepare('SELECT id FROM routine_runs WHERE routine_id=?').all(id) as { id: string }[]
    for (const run of runs) {
      this.closeApproval(run.id)
      this.db
        .prepare('DELETE FROM app_state WHERE key IN (?, ?, ?, ?)')
        .run(promptKey(run.id), stepsKey(run.id), postKey(run.id), toldKey(run.id))
    }
    this.db.prepare('DELETE FROM app_state WHERE key=?').run(logKey(id))
    this.db.prepare('DELETE FROM routines WHERE id=?').run(id)
    this.changed()
  }

  // Failover. A routine travels whole to its standby and to a host it moves to; only one host runs it at a time.

  /** The routine as its standby or a new host gets it; null for a webhook routine, whose address is this host's. */
  transferable(id: string): RoutineTransfer | null {
    const routine = this.get(id)
    if (routine.rule.kind === 'webhook') return null
    const {
      projectId,
      workspaceId: _w,
      sourceTaskId: _s,
      targetTaskId: _t,
      answerTaskId: _a,
      ...input
    } = routineSchema.parse(routine)
    const started = this.db
      .prepare("SELECT MAX(due_at) AS due FROM routine_runs WHERE routine_id=? AND status NOT IN ('queued','missed')")
      .get(id) as { due: number | null }
    const { forgeSeen, forgeSeenAlso, checksSeen } = this.stored(id)
    return {
      id,
      term: routine.term ?? 0,
      state: routine.state,
      nextRunAt: routine.nextRunAt,
      createdAt: routine.createdAt,
      routine: input,
      projectName:
        projectId === NO_PROJECT ? null : (this.workspace.listProjects().find((p) => p.id === projectId)?.name ?? null),
      lastStartedDueAt: started.due,
      ...(forgeSeen ? { forgeSeen } : {}),
      ...(forgeSeenAlso ? { forgeSeenAlso } : {}),
      ...(checksSeen ? { checksSeen } : {}),
    }
  }

  /**
   * Makes a routine from another host run here at `term`, with access no higher than `ceiling`. A missed occurrence
   * runs once unless the other host already started it, and a routine already here under that id is replaced.
   */
  adopt(
    transfer: RoutineTransfer,
    options: {
      term: number
      ceiling: RoutineInput['settings']['access']
      movedFrom?: Routine['movedFrom']
      standbyHostId?: string | null
    },
    now = Date.now(),
  ): Routine {
    const named = transfer.projectName?.toLowerCase()
    const project = named ? this.workspace.listProjects().find((p) => p.name.toLowerCase() === named) : undefined
    if (named && !project) throw new Error(`No repository here is named "${transfer.projectName}". Add it first.`)
    const { standbyHostId: _standby, ...routine } = transfer.routine
    const value = this.validate({
      ...routine,
      projectId: project?.id ?? NO_PROJECT,
      settings: { ...routine.settings, access: cappedAccess(routine.settings.access, options.ceiling) },
      ...(options.standbyHostId !== undefined ? { standbyHostId: options.standbyHostId } : {}),
    })
    let nextRunAt = transfer.nextRunAt
    let state = transfer.state
    if (state === 'active' && nextRunAt !== null && nextRunAt <= now) {
      const missed = missedRunAfterTakeover(
        latestOccurrence(value.rule, value.timezone, nextRunAt, now),
        transfer.lastStartedDueAt,
      )
      // A missed occurrence stays due, so the next tick runs it as any late run; one already started is skipped.
      nextRunAt = missed ?? nextOccurrence(value.rule, value.timezone, now)
      if (nextRunAt === null && value.rule.kind === 'once') state = 'completed'
    }
    if (this.find(transfer.id)) this.delete(transfer.id)
    const data = {
      ...value,
      failuresAfter: this.lastRunMark(),
      term: options.term,
      ...(options.movedFrom ? { movedFrom: options.movedFrom } : {}),
      ...(transfer.forgeSeen ? { forgeSeen: transfer.forgeSeen } : {}),
      ...(transfer.forgeSeenAlso ? { forgeSeenAlso: transfer.forgeSeenAlso } : {}),
      ...(transfer.checksSeen ? { checksSeen: transfer.checksSeen } : {}),
    }
    this.db
      .prepare('INSERT INTO routines VALUES (?, ?, ?, ?, ?)')
      .run(transfer.id, JSON.stringify(data), state, nextRunAt, transfer.createdAt)
    this.changed()
    return this.get(transfer.id)
  }

  /** The person saw that the routine moved here; the notice goes. */
  dismissMoved(id: string): Routine {
    this.get(id)
    this.patchData(id, { movedFrom: undefined })
    this.changed()
    return this.get(id)
  }

  // Webhooks. A request arrives with its address token, already read and size-checked by the host; the signature is
  // checked here because only the routine knows its secret.

  /** The routine a token belongs to, with its secret; null for an unknown token. */
  webhookTarget(token: string): { routine: Routine; secret: string | null } | null {
    for (const row of this.db
      .prepare("SELECT * FROM routines WHERE json_extract(data, '$.webhookToken') = ?")
      .all(token) as unknown as RoutineRow[]) {
      const routine = mapRoutine(row)
      if (routine.rule.kind === 'webhook') return { routine, secret: this.stored(row.id).webhookSecret ?? null }
    }
    return null
  }
  /** The routine's address on every route, and its secret for pasting into the sender. */
  webhook(id: string): { path: string; urls: { url: string; via: string }[]; secret: string | null } {
    if (this.get(id).rule.kind !== 'webhook') throw new Error('This routine does not start from webhooks')
    const stored = this.stored(id)
    const path = `/hooks/${stored.webhookToken}`
    return {
      path,
      urls: this.webhookBases().map((base) => ({ url: `${base.url.replace(/\/$/, '')}${path}`, via: base.via })),
      secret: stored.webhookSecret ?? null,
    }
  }
  rotateWebhook(id: string): Routine {
    const routine = this.get(id)
    if (routine.rule.kind !== 'webhook') throw new Error('This routine does not start from webhooks')
    this.patchData(id, { webhookToken: newToken(), webhookSecret: routine.rule.signature ? newSecret() : null })
    this.changed()
    return this.get(id)
  }
  setWebhookSecret(id: string, secret: string | null): Routine {
    const routine = this.get(id)
    if (routine.rule.kind !== 'webhook') throw new Error('This routine does not start from webhooks')
    if (secret !== null && !routine.rule.signature) throw new Error('Choose how the sender signs requests first')
    this.patchData(id, { webhookSecret: secret })
    this.changed()
    return this.get(id)
  }
  deliveries(id: string): WebhookDelivery[] {
    this.get(id)
    return this.log(id).map(({ replayKey: _replayKey, ...delivery }) => delivery)
  }
  private log(id: string): StoredDelivery[] {
    return this.workspace.getAppState<StoredDelivery[]>(logKey(id), [])
  }
  private record(delivery: StoredDelivery): WebhookDelivery {
    this.workspace.setAppState(
      logKey(delivery.routineId),
      [delivery, ...this.log(delivery.routineId)].slice(0, MAX_LOGGED_DELIVERIES),
    )
    this.changed()
    const { replayKey: _replayKey, ...shown } = delivery
    return shown
  }

  /**
   * Decides what one request does: filters, repeats, age and a burst for the same subject are checked in that order,
   * and every request is logged with its outcome. `signed` is false when the signature did not check out.
   */
  deliver(routine: Routine, request: WebhookRequest, options: { signed: boolean; now?: number }): WebhookDelivery {
    const rule = routine.rule as WebhookTrigger
    const now = options.now ?? Date.now()
    const summary = clipText(describeRequest(rule.source, request), 200)
    const base = {
      id: randomUUID(),
      routineId: routine.id,
      receivedAt: now,
      summary,
      runId: null,
      excerpt: excerpt(request, rule.fields),
      replayKey: rule.replayKey ? renderKey(rule.replayKey, request) : null,
    }
    const skip = (outcome: WebhookDelivery['outcome'], detail: string) => this.record({ ...base, outcome, detail })
    if (!options.signed) return skip('bad-signature', 'The signature did not match the secret. Nothing ran.')
    const failed = failedFilter(request, rule.filters)
    if (failed)
      return skip(
        'filtered',
        `${failed.path} ${failed.op}${'value' in failed ? ` ${Array.isArray(failed.value) ? failed.value.join(', ') : failed.value}` : ''} did not match.`,
      )
    if (
      base.replayKey &&
      this.log(routine.id).some(
        (entry) =>
          entry.replayKey === base.replayKey &&
          now - entry.receivedAt < REPLAY_WINDOW_MS &&
          entry.outcome !== 'bad-signature',
      )
    )
      return skip('duplicate', 'The sender sent this delivery again; it already arrived.')
    if (routine.state !== 'active') return skip('paused', 'The routine is paused.')
    return this.queueFromDelivery(routine, request, base, 'started', now, base.excerpt, rule)
  }

  /** Queues a run for a delivery, or folds it into a run still waiting for the same subject. */
  private queueFromDelivery(
    routine: Routine,
    request: WebhookRequest,
    base: Omit<StoredDelivery, 'outcome' | 'detail'>,
    outcome: 'started' | 'test' | 'replayed',
    now: number,
    requestExcerpt = base.excerpt,
    /** Which of the routine's triggers this came from; its main rule unless an `alsoOn` event. */
    rule: RoutineRule = routine.rule,
  ): WebhookDelivery {
    // A wait runs on its first event only; several can arrive in one look, before the caller's copy is stale.
    const current = routine.once ? this.find(routine.id) : null
    if (routine.once && current?.state !== 'active') {
      const ended = { ...base, outcome: 'paused' as const, detail: 'The wait already ended.' }
      if (current) return this.record(ended)
      const { replayKey: _replayKey, ...shown } = ended
      return shown
    }
    // A new issue or pull request arrives once, so only webhook requests have a subject to fold together.
    const coalesceKey = rule.kind === 'webhook' && rule.coalesceKey ? renderKey(rule.coalesceKey, request) : null
    const coalesceSeconds = rule.kind === 'webhook' ? rule.coalesceSeconds : 0
    const origin: RunOrigin =
      rule.kind === 'forge'
        ? rule.event === 'issue-opened'
          ? 'issue'
          : 'pull-request'
        : rule.kind === 'connector'
          ? 'connector'
          : rule.kind === 'checks'
            ? 'check-failed'
            : 'webhook'
    const prompt: RunPrompt = {
      prompt: webhookPrompt(
        routine.once ? waitPrompt(routine, null) : routine.prompt,
        base.summary,
        requestExcerpt,
        DateTime.fromMillis(base.receivedAt, { zone: routine.timezone }).toFormat('LLL d HH:mm'),
        origin,
      ),
      title: clipText(`${routine.name} · ${base.summary}`, 200),
      coalesceKey,
      queuedAt: now,
      ...(routine.once ? { wait: {} } : {}),
    }
    const waiting = this.db
      .prepare(
        `SELECT ${RUN_COLUMNS} FROM routine_runs WHERE routine_id=? AND status='queued' AND task_id IS NULL ORDER BY due_at`,
      )
      .all(routine.id) as unknown as RoutineRun[]
    if (coalesceKey && outcome === 'started') {
      const same = waiting.find((run) => {
        const queued = this.workspace.getAppState<RunPrompt | null>(promptKey(run.id), null)
        return queued?.coalesceKey === coalesceKey && now - queued.queuedAt < coalesceSeconds * 1000
      })
      if (same) {
        // The latest request describes the subject best, so the waiting run takes its prompt.
        this.workspace.setAppState(promptKey(same.id), { ...prompt, queuedAt: now })
        return this.record({
          ...base,
          outcome: 'coalesced',
          detail: 'Joined a run already waiting for the same subject.',
          runId: same.id,
        })
      }
    }
    if (waiting.length >= MAX_WAITING_RUNS)
      return this.record({
        ...base,
        outcome: 'paused',
        detail: `${MAX_WAITING_RUNS} runs are already waiting. Replay it once they finish.`,
      })
    let due = now
    while (this.db.prepare('SELECT 1 FROM routine_runs WHERE routine_id=? AND due_at=?').get(routine.id, due)) due++
    const runId = randomUUID()
    this.db
      .prepare("INSERT INTO routine_runs (id,routine_id,due_at,status,created_at,term) VALUES (?,?,?,'queued',?,?)")
      .run(runId, routine.id, due, now, routine.term ?? 0)
    this.workspace.setAppState(promptKey(runId), prompt)
    this.workspace.setAppState(
      triggerKey(runId),
      rule.kind === 'forge' || rule.kind === 'connector'
        ? rule.event
        : rule.kind === 'checks'
          ? 'check-failed'
          : rule.kind,
    )
    // The event came first: the wait takes no more events and its deadline no longer applies.
    if (routine.once)
      this.db.prepare("UPDATE routines SET state='completed', next_run_at=NULL WHERE id=?").run(routine.id)
    const delivery = this.record({ ...base, outcome, detail: null, runId })
    void this.tick()
    return delivery
  }

  replay(id: string, deliveryId: string, now = Date.now()): WebhookDelivery {
    const routine = this.get(id)
    const original = this.log(id).find((entry) => entry.id === deliveryId)
    if (!original || !untimedRule(routine.rule)) throw new Error('That delivery is no longer in the log')
    // The log keeps only the excerpt, so the replay runs on what the agent would have read.
    return this.queueFromDelivery(
      routine,
      { headers: {}, body: {} },
      { ...original, id: randomUUID(), receivedAt: now, runId: null, replayKey: null },
      'replayed',
      now,
      original.excerpt,
    )
  }

  // New issues and pull requests. The host's look at the repositories (`ForgeTriggers`) finds them; what each one does
  // is decided and logged here, the same way as a webhook request.

  /** A trigger's place: the main rule's, or one in `alsoOn`. */
  forgeSeen(id: string, event: ForgeEvent): ForgeSeen | null {
    const stored = this.stored(id)
    return stored.forgeSeen?.event === event ? stored.forgeSeen : (stored.forgeSeenAlso?.[event] ?? null)
  }
  /** Moves a routine's place in one repository forward, never back, so a slow look cannot undo a newer one. */
  markForgeSeen(id: string, slug: string, number: number, event: ForgeEvent): void {
    const stored = this.stored(id)
    const seen = this.forgeSeen(id, event)
    if (!seen || (seen.repos[slug] ?? -1) >= number) return
    const next = { ...seen, repos: { ...seen.repos, [slug]: number } }
    if (stored.forgeSeen?.event === event) this.patchData(id, { forgeSeen: next })
    else this.patchData(id, { forgeSeenAlso: { ...stored.forgeSeenAlso, [event]: next } })
  }
  /**
   * One issue or pull request a routine found opened: logged like a webhook delivery, and run unless `skip` says why
   * not. An item already in the log never runs again.
   */
  forgeOpened(
    routine: Routine,
    slug: string,
    item: OpenedItem,
    skip: string | null,
    now = Date.now(),
    rule: RoutineRule = routine.rule,
  ): WebhookDelivery {
    if (rule.kind !== 'forge') throw new Error('This routine does not start from new issues or pull requests')
    const issue = rule.event === 'issue-opened'
    const request: WebhookRequest = {
      headers: {},
      body: {
        repository: slug,
        number: item.number,
        title: item.title,
        url: item.url,
        author: item.author,
        labels: item.labels,
        ...(issue ? {} : { draft: item.draft }),
        body: clipText(item.body, FORGE_BODY_CHARS),
      },
    }
    const base = {
      id: randomUUID(),
      routineId: routine.id,
      receivedAt: now,
      summary: clipText(`${issue ? 'Issue' : 'Pull request'} ${slug}#${item.number} · ${item.title}`, 200),
      runId: null,
      excerpt: excerpt(request, []),
      replayKey: item.url,
    }
    const record = (outcome: WebhookDelivery['outcome'], detail: string) => this.record({ ...base, outcome, detail })
    if (skip) return record('filtered', skip)
    if (this.log(routine.id).some((entry) => entry.replayKey === item.url))
      return record('duplicate', 'This item already started a run.')
    if (routine.state !== 'active') return record('paused', 'The routine is paused.')
    return this.queueFromDelivery(routine, request, base, 'started', now, base.excerpt, rule)
  }

  // Connector events. The host's look at each connected service (`ConnectorTriggers`) lists what is there now; what is
  // new is decided and logged here, the same way as a webhook request.

  /**
   * What a connector routine's service lists now. The first look after saving or resuming only takes note; later looks
   * start a run for each item not seen before.
   */
  connectorItems(id: string, read: ConnectorRead, now = Date.now()): WebhookDelivery[] {
    const routine = this.find(id)
    if (!routine || routine.rule.kind !== 'connector') return []
    const seen = this.stored(id).connectorSeen
    // An edit to another event resets the place; a read begun before it belongs to the old one.
    if (!seen || seen.event !== routine.rule.event) return []
    const sources = read.sources ?? ['']
    // A place primed before accounts were named had looked only at the one unnamed account.
    const looked = new Set(seen.primed ? (seen.sources ?? ['']) : [])
    const known = new Set(seen.keys)
    const fresh = read.items.filter((item) => !known.has(item.key))
    // The place moves first: a crash in between loses these items rather than starting them twice.
    this.patchData(id, {
      connectorSeen: {
        ...seen,
        primed: true,
        keys: [...seen.keys, ...fresh.map((item) => item.key)].slice(-MAX_SEEN_KEYS),
        sources: [...new Set([...looked, ...sources])],
      },
    })
    return fresh.filter((item) => looked.has(item.source ?? '')).map((item) => this.connectorEvent(routine, item, now))
  }

  private connectorEvent(routine: Routine, item: ConnectorItem, now: number): WebhookDelivery {
    const request: WebhookRequest = { headers: {}, body: item.fields }
    const base = {
      id: randomUUID(),
      routineId: routine.id,
      receivedAt: now,
      summary: clipText(item.summary, 200),
      runId: null,
      excerpt: excerpt(request, []),
      replayKey: item.key,
    }
    const record = (outcome: WebhookDelivery['outcome'], detail: string) => this.record({ ...base, outcome, detail })
    if (this.log(routine.id).some((entry) => entry.replayKey === item.key))
      return record('duplicate', 'This item already started a run.')
    if (routine.state !== 'active') return record('paused', 'The routine is paused.')
    return this.queueFromDelivery(routine, request, base, 'started', now, base.excerpt)
  }

  // Failed CI runs. The host's look at each branch (`CheckTriggers`) finds them; what each one does is decided and
  // logged here, the same way as a webhook request.

  /** What a "Check failed" routine has handled; null when it has another rule. */
  checksSeen(id: string): ChecksSeen | null {
    return this.find(id)?.rule.kind === 'checks' ? (this.stored(id).checksSeen ?? null) : null
  }
  /** Records a run as handled, before it starts anything: a crash in between loses it rather than starting it twice. */
  markChecksSeen(id: string, key: string): void {
    const seen = this.checksSeen(id)
    if (!seen || seen.runs.includes(key)) return
    this.patchData(id, { checksSeen: { ...seen, runs: [...seen.runs, key].slice(-MAX_SEEN_RUNS) } })
  }
  /** How the routine's last look at CI went; written only when it changed, so a quiet look costs nothing. */
  setCheckStatus(id: string, status: CheckTriggerStatus): void {
    const current = this.stored(id).checkStatus
    const { at: _was, ...before } = current ?? { at: 0 }
    const { at: _now, ...after } = status
    if (current && JSON.stringify(before) === JSON.stringify(after)) return
    this.patchData(id, { checkStatus: status })
    this.changed()
  }
  /** One failed run: logged like a webhook delivery and run, with its failing jobs and the end of their logs. */
  checkFailed(routine: Routine, failure: CheckFailure, now = Date.now()): WebhookDelivery {
    const { run } = failure
    const key = `${failure.repo}#${run.id}`
    const fields = {
      repository: failure.repo,
      host: CHECK_HOST_NAMES[failure.host],
      branch: failure.branch,
      run: run.name,
      url: run.url,
      commit: run.sha.slice(0, 12),
      failedJobs: failure.failedJobs,
    }
    const logs = clipText(redactSecrets(failure.logs.join('\n\n')), CHECK_LOG_CHARS)
    const text = [
      JSON.stringify(fields, null, 2),
      logs ? `\nEnd of the failed jobs’ logs:\n\n${logs}` : '\nNo log of the failed jobs could be read.',
    ].join('\n')
    const base = {
      id: randomUUID(),
      routineId: routine.id,
      receivedAt: now,
      summary: clipText(
        `${failure.repo}@${failure.branch} · ${run.name}${failure.failedJobs.length ? ` · ${failure.failedJobs.join(', ')}` : ''}`,
        200,
      ),
      runId: null,
      excerpt: text,
      replayKey: key,
    }
    const record = (outcome: WebhookDelivery['outcome'], detail: string) => this.record({ ...base, outcome, detail })
    if (this.log(routine.id).some((entry) => entry.replayKey === key && entry.outcome !== 'filtered'))
      return record('duplicate', 'This run already started a run.')
    if (routine.state !== 'active') return record('paused', 'The routine is paused.')
    return this.queueFromDelivery(routine, { headers: {}, body: fields }, base, 'started', now, text)
  }
  /** A run the CI host never ran: logged so the person sees why nothing started, and never run. */
  checkSkipped(routine: Routine, repo: string, branch: string, runName: string, detail: string, now = Date.now()) {
    return this.record({
      id: randomUUID(),
      routineId: routine.id,
      receivedAt: now,
      summary: clipText(`${repo}@${branch} · ${runName}`, 200),
      runId: null,
      excerpt: '',
      replayKey: null,
      outcome: 'filtered',
      detail,
    })
  }

  sendTest(id: string, now = Date.now()): WebhookDelivery {
    const routine = this.get(id)
    const rule = routine.rule
    if (rule.kind !== 'webhook') throw new Error('This routine does not start from webhooks')
    const preset = WEBHOOK_PRESETS.find((entry) => entry.source === rule.source) ?? WEBHOOK_PRESETS.at(-1)!
    const request = sampleRequest({
      ...preset,
      filters: rule.filters,
      fields: rule.fields.length ? rule.fields : preset.fields,
    })
    return this.queueFromDelivery(
      routine,
      request,
      {
        id: randomUUID(),
        routineId: id,
        receivedAt: now,
        summary: `Test · ${describeRequest(rule.source, request)}`,
        runId: null,
        excerpt: excerpt(request, rule.fields),
        replayKey: null,
      },
      'test',
      now,
    )
  }
  runNow(id: string): RoutineRun {
    if (this.get(id).once) throw new Error('A wait runs on its event or at its deadline. Cancel it instead.')
    if (
      this.db
        .prepare(
          "SELECT 1 FROM routine_runs WHERE routine_id=? AND status IN ('queued','running','needs-input') LIMIT 1",
        )
        .get(id)
    )
      throw new Error('This routine already has an active run')
    const run = this.enqueue(id, Date.now())
    this.changed()
    void this.tick()
    return run
  }
  private enqueue(id: string, due: number): RoutineRun {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO routine_runs (id,routine_id,due_at,status,created_at,term) VALUES (?,?,?,'queued',?,?)",
      )
      .run(randomUUID(), id, due, Date.now(), this.find(id)?.term ?? 0)
    return this.db
      .prepare(`SELECT ${RUN_COLUMNS} FROM routine_runs WHERE routine_id=? AND due_at=?`)
      .get(id, due) as unknown as RoutineRun
  }
  recover(): void {
    // A run with steps carries on from its step: a check runs again, an approval keeps waiting, and a step whose turn
    // had ended goes on to the next. Only a turn cut off mid-way, and not resumed, ends the run as interrupted.
    const live = this.db
      .prepare(
        "SELECT id, session_id AS sessionId FROM routine_runs WHERE status IN ('running','needs-input') AND session_id IS NOT NULL",
      )
      .all() as { id: string; sessionId: string }[]
    for (const run of live) {
      const state = this.stepState(run.id)
      if (
        state?.phase === 'agent' &&
        !this.db.prepare('SELECT 1 FROM agent_recovery WHERE session_id=?').get(run.sessionId)
      )
        this.saveSteps(run.id, { ...state, phase: 'ended' })
    }
    // A run with no thread was posting to a chat: whether it arrived is unknown, so it is not sent again.
    this.db
      .prepare(
        "UPDATE routine_runs SET status='failed', error='Ramu stopped while posting, so the message may not have been sent.' WHERE status='running' AND session_id IS NULL",
      )
      .run()
    this.db
      .prepare(
        "UPDATE routine_runs SET status='interrupted', error='Background service restarted. Open the thread to inspect and continue; actions were not replayed.' WHERE status IN ('running','needs-input') AND NOT EXISTS (SELECT 1 FROM agent_recovery WHERE agent_recovery.session_id = routine_runs.session_id) AND NOT EXISTS (SELECT 1 FROM app_state WHERE app_state.key = 'routine-run-steps:' || routine_runs.id)",
      )
      .run()
  }
  /** An approval nobody can act on any more leaves Needs you. */
  private closeApproval(runId: string): void {
    const state = this.stepState(runId)
    const run = this.db
      .prepare("SELECT session_id AS sessionId FROM routine_runs WHERE id=? AND status='needs-input'")
      .get(runId) as { sessionId: string | null } | undefined
    if (state?.phase !== 'approval' || !state.requestId || !run?.sessionId) return
    try {
      this.agents.closeQuestion(run.sessionId, state.requestId, 'obsolete', 'The routine was deleted.')
    } catch {
      // Already answered or closed, or its thread is gone.
    }
  }
  private stepState(runId: string): RunSteps | null {
    return this.workspace.getAppState<RunSteps | null>(stepsKey(runId), null)
  }
  private saveSteps(runId: string, state: RunSteps): void {
    this.workspace.setAppState(stepsKey(runId), state)
  }
  /** A run of a routine with steps starts on its prompt, with the routine's steps as they are now. */
  private beginSteps(runId: string, s: Routine): void {
    if (s.steps?.length) this.saveSteps(runId, { steps: s.steps, at: 0, phase: 'agent', fixes: 0 })
  }
  private setRun(runId: string, status: RoutineRun['status'], error: string | null = null): void {
    const before = this.db
      .prepare('SELECT status, session_id AS sessionId, routine_id AS routineId FROM routine_runs WHERE id=?')
      .get(runId) as Pick<RoutineRun, 'status' | 'sessionId' | 'routineId'> | undefined
    this.db.prepare('UPDATE routine_runs SET status=?, error=COALESCE(?, error) WHERE id=?').run(status, error, runId)
    if (status !== 'running' && status !== 'queued') this.endPlanUse(runId)
    if (
      (status === 'completed' || status === 'failed') &&
      before?.sessionId &&
      (before.status === 'running' || before.status === 'needs-input')
    ) {
      const reminded = this.workspace.getAppState(toldKey(runId), false)
      if (reminded) this.db.prepare('DELETE FROM app_state WHERE key=?').run(toldKey(runId))
      try {
        const outcome = status === 'completed' ? 'done' : 'failed'
        this.runEnded({ runId, routineId: before.routineId, sessionId: before.sessionId, outcome, reminded })
      } catch {}
    }
    if (status === 'failed') {
      const row = this.db.prepare('SELECT routine_id AS id FROM routine_runs WHERE id=?').get(runId) as
        { id: string } | undefined
      if (row) this.pauseAfterFailures(row.id)
    }
    this.changed()
  }

  /** Moves a run with steps along: follows the agent's turn, runs a check, or reads the answer to an approval. */
  private async followSteps(run: RoutineRun, state: RunSteps): Promise<void> {
    // A check, and whatever its result starts, moves the run on by itself; a tick meanwhile could send a step twice.
    if (this.checking.has(run.id)) return
    const sessionId = run.sessionId!
    if (state.phase === 'check') {
      if (run.status !== 'running') this.setRun(run.id, 'running')
      void this.runCheck(run, state)
      return
    }
    if (state.phase === 'approval') {
      const answer = this.approvalAnswer(sessionId, state.requestId!)
      if (answer === 'waiting') {
        if (run.status !== 'needs-input') this.setRun(run.id, 'needs-input')
        return
      }
      if (answer === 'approved') return this.advance(run, state)
      this.setRun(run.id, 'cancelled', `Declined at step ${state.at + 1}.`)
      return
    }
    // A thread whose turn ended before a restart reads as restored until something sends it a message.
    const ended = state.phase === 'ended' && this.agents.get(sessionId).state === 'restored'
    if (ended && this.agents.queued(sessionId).length) return
    const outcome = ended ? endedTurnOutcome(this.db, sessionId) : this.outcome(run)
    if (outcome.status !== 'completed') {
      if (outcome.status !== run.status) this.setRun(run.id, outcome.status, outcome.error)
      return
    }
    // The agent finished its fix of a failed check, so the check runs again; any other step is done.
    if (state.steps[state.at - 1]?.kind === 'check') {
      const next: RunSteps = { ...state, phase: 'check' }
      this.saveSteps(run.id, next)
      this.changed()
      void this.runCheck(run, next)
      return
    }
    await this.advance(run, state)
  }

  /** What the person said to an approval: only its first option, Approve, lets the run go on. */
  private approvalAnswer(sessionId: string, requestId: string): 'waiting' | 'approved' | 'declined' {
    const status = this.agents.questionStatus(sessionId, requestId)
    if (!status.outcome) return 'waiting'
    const approve = status.request.questions[0]?.options[0]?.label.trim().toLowerCase()
    const answer = Object.values(status.answers)[0]?.trim().toLowerCase()
    return status.outcome === 'answered' && approve && answer === approve ? 'approved' : 'declined'
  }

  /** Starts the step after the current one, or completes the run after its last. */
  private async advance(run: RoutineRun, state: RunSteps): Promise<void> {
    const at = state.at + 1
    const step = state.steps[at - 1]
    if (!step) {
      this.setRun(run.id, 'completed')
      return
    }
    const sessionId = run.sessionId!
    if (step.kind === 'check') {
      const next: RunSteps = { steps: state.steps, at, phase: 'check', fixes: 0 }
      this.saveSteps(run.id, next)
      this.setRun(run.id, 'running')
      void this.runCheck(run, next)
      return
    }
    const name = this.find(run.routineId)?.name ?? ''
    if (step.kind === 'approve') {
      const requestId = this.agents.askRoutineApproval(sessionId, run.id, name, step.question)
      this.saveSteps(run.id, { steps: state.steps, at, phase: 'approval', fixes: 0, requestId })
      this.setRun(run.id, 'needs-input')
      return
    }
    // Saved first: a send that fails ends the run, rather than a retry sending the same step twice.
    this.saveSteps(run.id, { steps: state.steps, at, phase: 'agent', fixes: 0 })
    try {
      await this.agents.submit(sessionId, step.prompt, 'queue', [], undefined, true, {
        kind: 'ramu',
        title: 'Routine step: {0}',
        values: { 0: name },
        detail: clipText(step.prompt, 20_000),
      })
      this.setRun(run.id, 'running')
    } catch (error) {
      this.setRun(run.id, 'failed', `Step ${at + 1} could not be sent: ${messageOf(error)}`)
    }
  }

  /**
   * Runs a check step's command in the thread's folder. A pass goes on to the next
   * step; a failure goes back to the agent with its output, and after {@link MAX_CHECK_FIXES} fixes fails the run.
   */
  private async runCheck(run: RoutineRun, state: RunSteps): Promise<void> {
    const step = state.steps[state.at - 1]
    if (step?.kind !== 'check' || this.checking.has(run.id) || this.stopping) return
    const controller = new AbortController()
    this.checking.set(run.id, controller)
    try {
      const sessionId = run.sessionId!
      const result = await this.agents.goalProbes.verify(
        this.agents.get(sessionId).cwd,
        step.command,
        controller.signal,
      )
      // A stop cuts the check off; the run's step is unchanged, so it runs again after the restart.
      if (controller.signal.aborted || this.stopping) return
      const current = this.stepState(run.id)
      const live = this.db.prepare('SELECT status FROM routine_runs WHERE id=?').get(run.id) as
        { status: RoutineRun['status'] } | undefined
      if (current?.phase !== 'check' || current.at !== state.at || live?.status !== 'running') return
      if (result.ok) return await this.advance(run, current)
      const how = result.timedOut
        ? 'timed out'
        : result.code === null
          ? 'could not run'
          : `exited with code ${result.code}`
      const output = clipTail(redactSecrets(result.output.trim()), CHECK_OUTPUT)
      if (current.fixes >= MAX_CHECK_FIXES) {
        this.setRun(
          run.id,
          'failed',
          `Check \`${step.command}\` ${how} after ${MAX_CHECK_FIXES} fixes.${output ? `\n${output}` : ''}`,
        )
        return
      }
      this.saveSteps(run.id, { ...current, phase: 'agent', fixes: current.fixes + 1 })
      await this.agents.submit(
        sessionId,
        `The check \`${step.command}\` ${how}. Fix what it reports, then stop: Ramu runs the check again when you finish.${output ? `\n\nThe end of its output:\n\n\`\`\`\n${output}\n\`\`\`` : ''}`,
        'queue',
        [],
        undefined,
        true,
        { kind: 'ramu', title: 'Check failed: {0}', values: { 0: step.command }, detail: output || how },
      )
      this.changed()
    } catch (error) {
      this.setRun(run.id, 'failed', `Check \`${step.command}\` could not run: ${messageOf(error)}`)
    } finally {
      this.checking.delete(run.id)
    }
  }
  private outcome(run: RoutineRun): { status: RoutineRun['status']; error: string | null } {
    return threadOutcome(this.db, this.agents, run.sessionId!)
  }
  /**
   * A wait's deadline came before its event: one run says so in its thread (or a new one), and the person sees it in
   * **Needs you**. Queuing the same deadline again after a crash finds the run already there.
   */
  private deadlineReached(s: Routine, deadline: number, now: number): void {
    const day = waitDay(deadline, s.timezone, 'en-US')
    const run = this.enqueue(s.id, deadline)
    this.workspace.setAppState(promptKey(run.id), {
      prompt: waitPrompt(s, day),
      title: clipText(`${s.name} · not by ${day}`, 200),
      coalesceKey: null,
      queuedAt: now,
      wait: { day },
    } satisfies RunPrompt)
    this.workspace.setAppState(triggerKey(run.id), 'deadline')
    this.db.prepare("UPDATE routines SET state='completed', next_run_at=NULL WHERE id=?").run(s.id)
    try {
      this.waitEnded(s, { day })
    } catch {}
    this.changed()
  }
  async tick(now = Date.now()): Promise<void> {
    if (this.ticking || this.stopping) return
    this.ticking = true
    try {
      this.pauseUnread(now)
      const listed = this.list()
      this.watchDestinations(listed)
      for (const s of listed) {
        if (s.state !== 'active' || s.nextRunAt === null || s.nextRunAt > now) continue
        if (s.once) {
          this.deadlineReached(s, s.nextRunAt, now)
          continue
        }
        const due = this.dueKind(s, s.nextRunAt)
        if (due) {
          // A heads-up or a snoozed message is only a message: it starts no run and costs no model call.
          const occurrence = due.kind === 'heads-up' ? due.occurrence : s.nextRunAt
          if (due.kind === 'snooze') this.patchData(s.id, { snoozedUntil: undefined })
          // A heads-up that a downtime pushed past its time is dropped; the time itself still fires.
          if (due.kind === 'snooze' || occurrence > now) {
            if (postsMessage(s)) this.queuePost(s, s.nextRunAt, due.kind === 'heads-up' ? occurrence : null)
            else this.sendMessage(s, occurrence, due.kind === 'heads-up' ? due.minutes : null)
          }
          const next = this.nextDue(
            { ...s, snoozedUntil: undefined },
            due.kind === 'heads-up' && occurrence <= now ? occurrence - 1 : s.nextRunAt,
          )
          this.db
            .prepare('UPDATE routines SET next_run_at=?, state=? WHERE id=?')
            .run(next, next === null ? 'completed' : 'active', s.id)
          this.changed()
          continue
        }
        const latest = latestOccurrence(s.rule, s.timezone, s.nextRunAt, now)
        const skippedCount = skippedOccurrences(s.rule, s.timezone, s.nextRunAt, latest)
        this.db.exec('BEGIN IMMEDIATE')
        try {
          // Times that came and went while this host was off or asleep are kept as one missed run at the first of
          // them, so the gap shows in the routine's history rather than vanishing behind the run that catches up.
          if (skippedCount)
            this.db
              .prepare(
                "INSERT OR IGNORE INTO routine_runs (id,routine_id,due_at,status,error,created_at,term) VALUES (?,?,?,'missed',?,?,?)",
              )
              .run(
                randomUUID(),
                s.id,
                s.nextRunAt,
                `Missed ${skippedCount === 1 ? 'this time' : `${skippedCount} times from this one`} while the host was off or asleep; only the latest ran.`,
                // Listed just behind the run that catches up, which is the one the routine's latest state reads.
                Date.now() - 1,
                s.term ?? 0,
              )
          const run = this.enqueue(s.id, latest)
          const skipped = s.missedPolicy === 'skip' && now - latest > 60000
          if (skipped)
            this.db
              .prepare("UPDATE routine_runs SET status='missed', error='Skipped missed occurrence' WHERE id=?")
              .run(run.id)
          // A message alone is the whole run: it is sent as written, with no thread and no model call.
          else if (!s.prompt && !postsMessage(s))
            this.db.prepare("UPDATE routine_runs SET status='completed', attempts=1 WHERE id=?").run(run.id)
          // A group post goes out with the queued runs below, which record whether it arrived.
          if (!skipped && !postsMessage(s)) {
            this.sendMessage(s, latest, null)
            if (s.message && s.prompt) this.workspace.setAppState(toldKey(run.id), true)
          }
          const next = this.nextDue(s, now)
          this.db
            .prepare('UPDATE routines SET next_run_at=?, state=? WHERE id=?')
            .run(next, next === null ? 'completed' : 'active', s.id)
          this.db.exec('COMMIT')
        } catch (error) {
          this.db.exec('ROLLBACK')
          throw error
        }
        this.changed()
      }
      const queued = this.db
        .prepare(
          `SELECT ${RUN_COLUMNS} FROM routine_runs WHERE status='queued' AND (retry_at IS NULL OR retry_at <= ?) ORDER BY due_at LIMIT 20`,
        )
        .all(now) as unknown as RoutineRun[]
      for (const run of queued) {
        if (this.stopping) break
        // A run whose thread was deleted never finishes, and held every later run of its routine back for good.
        this.settleOrphanRuns(run.routineId)
        if (
          this.db
            .prepare(
              "SELECT 1 FROM routine_runs WHERE routine_id=? AND id!=? AND status IN ('running','needs-input') LIMIT 1",
            )
            .get(run.routineId, run.id)
        )
          continue
        const s = this.get(run.routineId)
        // A paused chat holds the runs that would go into it or its threads. Only the newest waits: resuming must not
        // send a day of missed times at once.
        if (s.targetTaskId && heldByPause(this.db, s.targetTaskId)) {
          this.db
            .prepare(
              "UPDATE routine_runs SET status='missed', error='Held while its chat was paused; only the latest runs' WHERE routine_id=? AND status='queued' AND due_at < (SELECT MAX(due_at) FROM routine_runs WHERE routine_id=? AND status='queued')",
            )
            .run(run.routineId, run.routineId)
          continue
        }
        // A run that already has its thread follows it; only one about to send needs its destination.
        if (!run.taskId && this.stopAtLostTarget(s, run)) continue
        // A wait's one run is the answer the person asked for; held at a limit, it would never end.
        if (s.prompt && !s.once && !run.sessionId && this.atLimit(s, now)) {
          // Refused before any spend; the message, if the routine has one, already went out at its time.
          this.setRun(run.id, 'missed', 'Monthly limit reached')
          this.pauseAtLimit(s)
          continue
        }
        if (postsMessage(s)) {
          await this.postRun(s, run, now)
          continue
        }
        if (!s.prompt && !(s.once && s.targetTaskId)) {
          this.db.prepare("UPDATE routine_runs SET status='completed', attempts=attempts+1 WHERE id=?").run(run.id)
          if (!s.once) this.sendMessage(s, run.dueAt, null)
          else {
            // Its deadline already told the person; an event with no thread to tell does so here.
            if (!this.workspace.getAppState<RunPrompt | null>(promptKey(run.id), null)?.wait?.day)
              try {
                this.waitEnded(s, { day: null })
              } catch {}
            this.delete(s.id)
          }
          this.changed()
          continue
        }
        if (s.answerTaskId) this.expectAnswer(run.id, s)
        try {
          const fromWebhook = this.workspace.getAppState<RunPrompt | null>(promptKey(run.id), null)
          const subject = fromWebhook ? (fromWebhook.coalesceKey ?? fromWebhook.title) : null
          this.workspace.setAppState(subjectKey(run.id), subject)
          const into = run.taskId ? null : this.threadFor(s, run, subject, now)
          if (into) {
            if (!this.roomFor(run, into)) continue
            await this.sendIntoThread(
              run,
              into,
              fromWebhook?.prompt ?? s.prompt,
              runCard(s, fromWebhook, 'Scheduled message: {0}'),
            )
            this.beginSteps(run.id, s)
            if (fromWebhook) this.db.prepare('DELETE FROM app_state WHERE key=?').run(promptKey(run.id))
            // A wait has said what it waited for; it ends here.
            if (s.once) this.delete(s.id)
            this.changed()
            continue
          }
          // A thread made for this run on an earlier try may have been deleted since; the run then starts a new one.
          const kept = run.taskId && this.threadExists(run.taskId) ? run.taskId : null
          const task = kept
            ? this.workspace.getTask(kept)
            : await this.workspace.createTask({
                projectId: s.projectId,
                title:
                  fromWebhook?.title ??
                  clipText(
                    `${s.name} · ${DateTime.fromMillis(run.dueAt, { zone: s.timezone }).toFormat('LLL d HH:mm')}`,
                    200,
                  ),
                mode: s.workspaceId ? 'worktree' : 'current',
                workspaceId: s.workspaceId ?? undefined,
              })
          this.db.prepare('UPDATE routine_runs SET task_id=? WHERE id=?').run(task.id, run.id)
          // The project may have moved to another identity since the routine was saved.
          this.checkIdentity(s)
          if (s.readOnly) markReadOnly(this.db, task.id)
          const scope = this.workspace.agentScope(task.id)
          // A login turned off since the routine was saved gives way to the next one that is on.
          const settings = withUsableLogin(s.settings, task.id)
          await this.agents.validateSettings(settings)
          // The run keeps its thread and its place in line; its card says it waits for room, with Start now.
          if (!this.roomFor(run, task.id)) {
            this.changed()
            continue
          }
          // Starting and recording the session are synchronous; no tick can claim this occurrence twice.
          const prompt = fromWebhook?.prompt ?? s.prompt
          // The routine's prompt opens the thread as the routine's message, not as something the person typed.
          const session = await this.agents.startReviewed(task.id, scope, prompt, settings, [], {
            kind: 'ramu',
            ...runCard(s, fromWebhook, 'Routine: {0}'),
            detail: clipText(prompt, 20_000),
          })
          if (fromWebhook) this.db.prepare('DELETE FROM app_state WHERE key=?').run(promptKey(run.id))
          this.db
            .prepare(
              "UPDATE routine_runs SET session_id=?, status='running', attempts=attempts+1, retry_at=NULL, error=NULL WHERE id=?",
            )
            .run(session.id, run.id)
          this.answerFrom(run.id, session.id, 0)
          this.startPlanUse(run.id, s)
          this.beginSteps(run.id, s)
          if (s.once) this.delete(s.id)
        } catch (error) {
          const attempts = run.attempts + 1
          this.db
            .prepare('UPDATE routine_runs SET attempts=?, status=?, retry_at=?, error=? WHERE id=?')
            .run(
              attempts,
              attempts >= 3 ? 'failed' : 'queued',
              attempts >= 3 ? null : now + [60000, 300000, 900000][attempts - 1]!,
              String(error),
              run.id,
            )
          if (attempts >= 3) {
            this.pauseAfterFailures(run.routineId)
            try {
              this.startFailed?.({ ...run, attempts, status: 'failed', error: String(error) })
            } catch {}
          }
        }
        this.changed()
      }
      const active = this.db
        .prepare(
          `SELECT ${RUN_COLUMNS} FROM routine_runs WHERE session_id IS NOT NULL AND status IN ('running','needs-input')`,
        )
        .all() as unknown as RoutineRun[]
      for (const run of active) {
        if (this.stopping) break
        const steps = this.stepState(run.id)
        // At its limit a run finishes the step it is on, then stops before the next, and the routine pauses.
        if (steps && steps.phase !== 'agent' && steps.phase !== 'check') {
          const routine = this.find(run.routineId)
          if (routine && this.atLimit(routine, now)) {
            this.setRun(run.id, 'cancelled', 'Monthly limit reached')
            this.pauseAtLimit(routine)
            continue
          }
        }
        if (steps) {
          try {
            await this.followSteps(run, steps)
          } catch (error) {
            // One run's thread going away must not hold up the other runs.
            if (run.taskId && !this.threadExists(run.taskId)) this.setRun(run.id, 'cancelled', 'Thread deleted')
            else this.setRun(run.id, 'failed', messageOf(error))
          }
          continue
        }
        const { status, error } = this.outcome(run)
        if (status !== run.status) this.setRun(run.id, status, error)
      }
      await this.sendAnswers(now)
    } finally {
      this.ticking = false
    }
  }
}
