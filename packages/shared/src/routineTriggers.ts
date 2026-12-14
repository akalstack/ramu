// What the routine editors on the desktop and the phone offer beyond a clock: ready-made triggers from connectors, the
// options a reminder has (heads-ups, until done) and how a limit is read. Pure, so both editors and the host agree.
import type {
  ConnectorEvent,
  ConnectorTrigger,
  HolidayNotice,
  Routine,
  RoutineEstimate,
  RoutineInput,
  RoutineRule,
  TimingRule,
} from './types'
import { english, type Say } from '@ramu/shared/timingWords'
import { WEBHOOK_PRESETS, webhookRule } from '@ramu/shared/webhooks'
import { CHECK_STARTER, checkRule } from '@ramu/shared/checkTriggers'

/**
 * What a trigger needs connected on the host before it can start anything. `issues` is any tracker Work → Issues reads;
 * `mail` and `calendar` are a Google or Microsoft connector with that part on; `github` is a GitHub or GitLab sign-in.
 */
export type TriggerNeed = 'issues' | 'github' | 'mail' | 'calendar' | 'slack'

/** Where each trigger stands on a host: ready, waiting for its connector, or connected but not watched there yet. */
export type TriggerState = 'ready' | 'set-up' | 'not-watched'

/** What each need asks the person to connect, in English; the editors translate it. */
export const NEED_LABELS: Record<TriggerNeed, string> = {
  issues: 'Needs Jira, Linear, GitHub or GitLab',
  github: 'Needs a GitHub or GitLab sign-in on this host',
  mail: 'Needs the Google or Microsoft connector with mail on',
  calendar: 'Needs the Google or Microsoft connector with the calendar on',
  slack: 'Needs the Slack connector',
}

/** What each connector event needs and how the editors name it. */
export const CONNECTOR_EVENTS: Record<ConnectorEvent, { label: string; needs: TriggerNeed }> = {
  'issue-assigned': { label: 'When an issue is assigned to me', needs: 'issues' },
  'review-requested': { label: 'When my review is requested', needs: 'github' },
  'mail-received': { label: 'When new mail arrives', needs: 'mail' },
  'meeting-soon': { label: 'Before a meeting', needs: 'calendar' },
  'slack-reaction': { label: 'When a Slack message gets my reaction', needs: 'slack' },
}

export interface TriggerPreset {
  id: string
  /** English; the editors translate it. */
  label: string
  /** What must be connected first, or null when the trigger works without a connector. */
  needs: TriggerNeed | null
  rule: RoutineRule
  /** A name and first prompt, filled in only where the person has not written their own. */
  name: string
  prompt: string
  /** Mail and calendar content is untrusted, so routines that read it start read-only. */
  readOnly?: boolean
}

const webhookPreset = (id: string) => webhookRule(WEBHOOK_PRESETS.find((preset) => preset.id === id)!)

/** Ready-made triggers, in the order the editors list them. */
export const TRIGGER_PRESETS: TriggerPreset[] = [
  {
    id: 'issue-assigned',
    label: 'Issue assigned to me',
    needs: 'issues',
    rule: { kind: 'connector', event: 'issue-assigned' },
    name: 'Work on issues assigned to me',
    prompt:
      'An issue was assigned to me. Read it, find what it needs in this project, make the change on a new branch, and open a pull request that references the issue. Ask me if the issue is unclear.',
  },
  {
    id: 'review-requested',
    label: 'Review requested from me',
    needs: 'github',
    rule: { kind: 'connector', event: 'review-requested' },
    name: 'Review pull requests I am asked to review',
    prompt:
      'My review was requested on this pull request. Read the change, run the relevant tests, and draft a review with what needs fixing before it can merge. Do not submit the review, push or merge.',
  },
  {
    id: 'check-failed',
    label: 'Check failed',
    needs: null,
    rule: checkRule(),
    name: CHECK_STARTER.name,
    prompt: CHECK_STARTER.prompt,
  },
  {
    id: 'nightly-dependency-check',
    label: 'Nightly dependency check',
    needs: null,
    rule: { kind: 'daily', time: '02:00' },
    name: 'Nightly dependency check',
    prompt:
      'Check this project for outdated or vulnerable packages. Update what is safe on a new branch, run the checks, and open a pull request only when they pass. List what you left out and why.',
  },
  {
    id: 'new-mail',
    label: 'New mail matching…',
    needs: 'mail',
    rule: { kind: 'connector', event: 'mail-received', match: '' },
    name: 'Summarize new mail',
    prompt: 'New mail arrived. Summarize it in two lines and say whether it needs me. Do not reply or send anything.',
    readOnly: true,
  },
  {
    id: 'before-meeting',
    label: 'Before a meeting',
    needs: 'calendar',
    rule: { kind: 'connector', event: 'meeting-soon', minutesBefore: 15 },
    name: 'Prepare for meetings',
    prompt:
      'A meeting starts soon. Gather what I need for it from its invitation, related mail, documents and issues, and give me a short brief.',
    readOnly: true,
  },
  {
    id: 'slack-reaction',
    label: 'Slack message reacted to with an emoji',
    needs: 'slack',
    rule: { kind: 'connector', event: 'slack-reaction', emoji: 'robot_face' },
    name: 'Handle Slack messages I react to',
    prompt: 'I handed you this Slack message with a reaction. Do what it asks, or tell me what is unclear.',
  },
  {
    id: 'sentry-error',
    label: 'New Sentry error',
    needs: null,
    rule: webhookPreset('sentry-new-issue'),
    name: 'Look into new Sentry errors',
    prompt: WEBHOOK_PRESETS.find((preset) => preset.id === 'sentry-new-issue')!.prompt,
  },
  {
    id: 'pagerduty-incident',
    label: 'PagerDuty incident',
    needs: null,
    rule: webhookPreset('pagerduty-incident'),
    name: 'Look into PagerDuty incidents',
    prompt: WEBHOOK_PRESETS.find((preset) => preset.id === 'pagerduty-incident')!.prompt,
  },
]

/** What a rule needs connected, or null when it starts without a connector. */
export const ruleNeeds = (rule: RoutineRule): TriggerNeed | null =>
  rule.kind === 'connector' ? CONNECTOR_EVENTS[rule.event].needs : null

const TRACKER_NAMES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', jira: 'Jira', linear: 'Linear' }
/** A tracker's name from its Work → Issues id, for text that has only the id. */
export const issueTrackerName = (id: string) => TRACKER_NAMES[id] ?? id.replace(/^connector:/, '')

/**
 * The trackers an "issue assigned to me" trigger can keep to: any tracker first, then each one connected on the host,
 * and the one the rule names even when it is no longer connected, so editing never drops it silently. Empty when there
 * is nothing to choose between: one tracker or none, and no tracker named.
 */
export function trackerChoices(
  connected: readonly { id: string; name: string }[],
  current?: string,
): { value: string; label: string }[] {
  const choices = connected.map((tracker) => ({ value: tracker.id, label: tracker.name }))
  if (current && !choices.some((choice) => choice.value === current))
    choices.push({ value: current, label: issueTrackerName(current) })
  return choices.length > 1 || current ? [{ value: '', label: 'Any tracker' }, ...choices] : []
}

/** How the editors and lists name a connector rule: an assigned-issue rule kept to one tracker says which. */
export function describeConnector(rule: ConnectorTrigger, say: Say = english): string {
  if (rule.event === 'issue-assigned' && rule.tracker)
    return say('When an issue in {0} is assigned to me', { 0: issueTrackerName(rule.tracker) })
  return say(CONNECTOR_EVENTS[rule.event].label)
}

/** A connector rule with one of its options changed, keeping only the options its event reads. */
export function connectorRule(event: ConnectorEvent, options: Omit<ConnectorTrigger, 'kind' | 'event'> = {}) {
  const rule: ConnectorTrigger = { kind: 'connector', event }
  if (event === 'mail-received') rule.match = options.match ?? ''
  if (event === 'meeting-soon') rule.minutesBefore = options.minutesBefore ?? 15
  if (event === 'slack-reaction') rule.emoji = (options.emoji ?? 'robot_face').replace(/:/g, '')
  if (event === 'issue-assigned' && options.tracker) rule.tracker = options.tracker
  return rule
}

/** Started by an event rather than a clock, so there are no times to preview. */
export const untimedRule = (rule: RoutineRule) =>
  rule.kind === 'webhook' || rule.kind === 'forge' || rule.kind === 'connector' || rule.kind === 'checks'

/** A reminder is a routine with a message for the person; the Reminders filter lists those. */
/** What each tanggal merah heads-up is called where a person picks or reads one. */
export const HOLIDAY_NOTICES: Record<HolidayNotice, string> = {
  week: 'Tanggal merah, this week and next',
  month: 'Tanggal merah, this month and next',
}

/** Said in place of the message box once Ramu writes the message. */
export const HOLIDAY_NOTICE_HELP =
  'Ramu writes it from Indonesia’s public holidays and cuti bersama, and posts nothing when no weekday is off.'

export const isReminder = (routine: Pick<Routine, 'message'>) => !!routine.message?.trim()

/** Whether a routine repeats on a clock, so changing its time asks **Just the next one** or **All from now**. */
export const repeats = (rule: RoutineRule) =>
  rule.kind === 'timing' ? rule.limit !== 1 : ['daily', 'weekly', 'monthly', 'interval'].includes(rule.kind)

/**
 * A clock rule as the same times in a timing rule, which is what carries heads-ups and "until done". `start` is the
 * moment it counts from; null for a rule that has no clock.
 */
export function asTiming(rule: RoutineRule, start: string): TimingRule | null {
  switch (rule.kind) {
    case 'timing':
      return rule
    case 'once':
      return { kind: 'timing', every: { unit: 'day', count: 1 }, start: rule.at, times: [clockOf(rule.at)], limit: 1 }
    case 'daily':
      return { kind: 'timing', every: { unit: 'day', count: 1 }, start, times: [rule.time] }
    case 'weekly':
      return {
        kind: 'timing',
        every: { unit: 'week', count: 1 },
        start,
        times: [rule.time],
        weekdays: rule.weekdays.map((day) => ({ day })),
      }
    case 'monthly':
      return { kind: 'timing', every: { unit: 'month', count: 1 }, start, times: [rule.time], monthDays: [rule.day] }
    case 'interval':
      return rule.minutes % 60 === 0
        ? { kind: 'timing', every: { unit: 'hour', count: rule.minutes / 60 }, start: rule.anchor, times: [] }
        : { kind: 'timing', every: { unit: 'minute', count: rule.minutes }, start: rule.anchor, times: [] }
    default:
      return null
  }
}

/** The wall-clock `HH:mm` an ISO instant carries in its own offset. */
const clockOf = (iso: string) => /T(\d\d:\d\d)/.exec(iso)?.[1] ?? '09:00'

/** Heads-ups the editors offer, in minutes before each time. */
export const HEADS_UP_CHOICES = [10, 30, 60, 24 * 60] as const

/** A heads-up added or removed, kept in order and within the five a rule may have. */
export function setHeadsUp(rule: TimingRule, minutes: number, on: boolean): TimingRule {
  const rest = (rule.headsUp ?? []).filter((entry) => entry !== minutes)
  const headsUp = (on ? [...rest, minutes] : rest).sort((a, b) => b - a).slice(0, 5)
  const { headsUp: _old, ...without } = rule
  return headsUp.length ? { ...without, headsUp } : without
}

/**
 * "Until done": every 30 minutes from `first` (the next time it was due) until the person marks it **Done**, for 24
 * hours at most. A rule that already repeats every half hour or sooner keeps its own pace.
 */
export function untilDone(rule: TimingRule, first: string): TimingRule {
  const { limit: _limit, ...open } = rule
  const minutes =
    rule.every.unit === 'minute' ? rule.every.count : rule.every.unit === 'hour' ? rule.every.count * 60 : Infinity
  if (minutes <= 30) return { ...open, untilDone: true }
  const { weekdays: _w, monthDays: _m, nthWeekdays: _n, lastWorkingDay: _l, months: _mo, ...plain } = open
  return { ...plain, every: { unit: 'minute', count: 30 }, start: first, times: [], untilDone: true }
}

/** The heads-up said in words, in English for the editors to translate: "1 day", "1 hour", "10 minutes". */
export function headsUpWords(minutes: number): { text: string; count: number } {
  if (minutes % 1440 === 0)
    return minutes === 1440
      ? { text: '1 day before', count: 1 }
      : { text: '{count} days before', count: minutes / 1440 }
  if (minutes % 60 === 0)
    return minutes === 60 ? { text: '1 hour before', count: 1 } : { text: '{count} hours before', count: minutes / 60 }
  return { text: '{count} minutes before', count: minutes }
}

/** Which unit a routine's limit is in: dollars on a login that pays per token, a share of the plan's window otherwise. */
export const limitUnit = (billed: boolean): 'usd' | 'planPercent' => (billed ? 'usd' : 'planPercent')

/** The limit typed in the editor, in the login's unit; an empty or zero value removes it. */
export function withLimit(input: RoutineInput, value: string, billed: boolean): RoutineInput {
  const amount = Number(value)
  const { limit: _old, ...rest } = input
  if (!value.trim() || !Number.isFinite(amount) || amount <= 0) return rest
  return { ...rest, limit: { [limitUnit(billed)]: amount } }
}

/** The limit as the editor shows it, in the login's unit; a limit in the other unit (the login changed) shows empty. */
export const limitText = (input: RoutineInput, billed: boolean) => String(input.limit?.[limitUnit(billed)] ?? '')

/**
 * The estimate beside the limit in words, English for `say` to translate: how often it runs, and what a month of runs
 * comes to once its runs have shown what one costs. A subscription is never given a dollar figure.
 */
export function estimateWords(estimate: RoutineEstimate, say: Say): string {
  if (estimate.free) return say('A message alone makes no model call.')
  const per = estimate.perRun
  if (estimate.runsPerMonth === null) {
    if (!per) return say('Runs when the event happens; the cost shows once it has run.')
    return estimate.billed
      ? say('About ${usd} a run.', { usd: per.usd.toFixed(2) })
      : say("About {percent}% of the plan's weekly limit a run.", { percent: round(per.planPercent) })
  }
  const runs = say('About {count} runs a month.', { count: estimate.runsPerMonth })
  if (!per) return `${runs} ${say('The cost shows once it has run.')}`
  return `${runs} ${
    estimate.billed
      ? say('About ${usd} a month.', { usd: (per.usd * estimate.runsPerMonth).toFixed(2) })
      : say("About {percent}% of the plan's weekly limit a month.", {
          percent: round(per.planPercent * estimate.runsPerMonth),
        })
  }`
}
const round = (value: number) => Math.round(value * 10) / 10

/**
 * Whether saving an edit asks **Just the next one** or **All from now**: a repeating reminder whose times changed. A
 * routine that only works, with no message, moves all its times.
 */
export function asksWhichTimes(before: Routine | undefined, after: RoutineInput): boolean {
  return (
    !!before &&
    isReminder(before) &&
    isReminder(after) &&
    repeats(before.rule) &&
    !untimedRule(after.rule) &&
    JSON.stringify(before.rule) !== JSON.stringify(after.rule)
  )
}

/** Reminders, or every routine: the filter above the list. */
export const filterRoutines = (routines: Routine[], filter: 'all' | 'reminders') =>
  filter === 'reminders' ? routines.filter(isReminder) : routines
