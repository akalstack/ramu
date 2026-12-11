import { DateTime } from 'luxon'
import { describeTiming } from '@ramu/shared/timingWords'
import type { TranslationValues } from '@ramu/shared/i18n'
import { currentLanguage } from '../i18n'
import {
  NO_PROJECT,
  type AgentSettings,
  type ConnectorEvent,
  type Routine,
  type RoutineInput,
  type RoutineRule,
  type RoutineRun,
  type RoutineStep,
} from '@ramu/shared/types'
import { stepText } from '@ramu/shared/routineSteps'
import {
  SOURCE_DEFAULTS,
  WEBHOOK_PRESETS,
  webhookRule,
  type WebhookPreset,
  type WebhookTrigger,
} from '@ramu/shared/webhooks'
import { FORGE_EVENTS } from '@ramu/shared/forgeTriggers'
import { CONNECTOR_EVENTS, describeConnector } from '@ramu/shared/routineTriggers'
import { describeChecks } from '@ramu/shared/checkTriggers'

// The pure parts of the routine editor and list on the Routines page: defaults, how a rule changes with its kind, and when saving is allowed.

const LOCAL_INPUT = "yyyy-MM-dd'T'HH:mm"

export const RULE_KINDS: RoutineRule['kind'][] = ['once', 'daily', 'weekly', 'monthly', 'interval', 'webhook']

/**
 * The trigger picker's value: a rule kind, or `forge:<event>` for the two new-item choices, which share one kind. The
 * new-item choices are offered only for a project with a repository on GitHub, where there is something to look at.
 */
export function triggerChoices(
  github: boolean,
  current?: RoutineRule,
): { value: string; label: string; disabled: boolean }[] {
  return [
    // A custom timing comes from an agent's routine tools; it stays listed while it is the routine's, and is kept as it is.
    ...(current?.kind === 'timing' ? [{ value: 'timing', label: 'Custom timing', disabled: false }] : []),
    ...RULE_KINDS.map((value) => ({
      value,
      label:
        value === 'interval'
          ? 'Every interval'
          : value === 'webhook'
            ? 'When a request arrives'
            : value[0]!.toUpperCase() + value.slice(1),
      disabled: false,
    })),
    ...FORGE_EVENTS.map((event) => ({
      value: `forge:${event}`,
      label: github
        ? FORGE_LABELS[event]
        : event === 'issue-opened'
          ? 'When a new issue is opened (needs a GitHub repository)'
          : 'When a new pull request is opened (needs a GitHub repository)',
      disabled: !github,
    })),
    ...(Object.keys(CONNECTOR_EVENTS) as ConnectorEvent[]).map((event) => ({
      value: `connector:${event}`,
      label: CONNECTOR_EVENTS[event].label,
      disabled: false,
    })),
    { value: 'checks', label: 'When a check fails', disabled: false },
  ]
}
const FORGE_LABELS = {
  'issue-opened': 'When a new issue is opened',
  'pull-request-opened': 'When a new pull request is opened',
} as const
export const triggerValue = (rule: RoutineRule) =>
  rule.kind === 'forge' ? `forge:${rule.event}` : rule.kind === 'connector' ? `connector:${rule.event}` : rule.kind

/** The preset a saved rule still matches, so the editor can show its name; null once filters were changed by hand. */
export function presetOf(rule: WebhookTrigger): WebhookPreset | null {
  return (
    WEBHOOK_PRESETS.find(
      (preset) => preset.source === rule.source && JSON.stringify(preset.filters) === JSON.stringify(rule.filters),
    ) ?? null
  )
}

/** Filter values for `in` are typed as a comma-separated list. */
export const splitList = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)

/** A new routine starts as a daily 09:00 run in the project of the open thread, or in no project. */
export function defaultRoutineInput(settings: AgentSettings, timezone: string, projectId: string | null): RoutineInput {
  return {
    name: '',
    prompt: '',
    projectId: projectId ?? NO_PROJECT,
    workspaceId: null,
    timezone,
    rule: { kind: 'daily', time: '09:00' },
    missedPolicy: 'latest',
    settings,
  }
}

/**
 * A new routine set on a thread: named after it, in its project and checkout, and sending each run into it, where its
 * own agent and settings answer.
 */
export function threadRoutineInput(
  settings: AgentSettings,
  timezone: string,
  thread: { id: string; title: string; projectId: string; workspaceId: string | null },
): RoutineInput {
  return {
    ...defaultRoutineInput(settings, timezone, thread.projectId),
    name: thread.title,
    workspaceId: thread.workspaceId,
    sourceTaskId: thread.id,
    targetTaskId: thread.id,
  }
}

/** The value of a `datetime-local` input: the routine's own one-time moment, or an hour from now, as wall-clock time in `zone`. */
export function onceLocalValue(rule: RoutineRule | undefined, zone: string, now: DateTime = DateTime.now()): string {
  const at = rule?.kind === 'once' ? DateTime.fromISO(rule.at, { zone }) : now.plus({ hours: 1 }).setZone(zone)
  return at.toFormat(LOCAL_INPUT)
}

/** The instant for a `datetime-local` value read as wall-clock time in `zone`; the input is returned as is when it is not a date. */
export function onceIso(value: string, zone: string): string {
  return DateTime.fromISO(value, { zone }).toISO() ?? value
}

/** The rule a frequency starts with when picked in the editor. */
export function ruleForKind(
  kind: RoutineRule['kind'],
  onceLocal: string,
  zone: string,
  now: DateTime = DateTime.now(),
): RoutineRule {
  switch (kind) {
    case 'once':
      return { kind, at: onceIso(onceLocal, zone) }
    case 'weekly':
      return { kind, time: '09:00', weekdays: [1, 2, 3, 4, 5] }
    case 'monthly':
      return { kind, time: '09:00', day: 1 }
    case 'interval':
      return { kind, minutes: 60, anchor: now.plus({ hours: 1 }).toISO()! }
    case 'webhook':
      return webhookRule(WEBHOOK_PRESETS[0]!)
    default:
      return { kind: 'daily', time: '09:00' }
  }
}

/** Ticks or unticks an ISO weekday (1 is Monday) without duplicates, in week order. */
export function setWeekday(weekdays: number[], day: number, on: boolean): number[] {
  const rest = weekdays.filter((entry) => entry !== day)
  return (on ? [...rest, day] : rest).sort((a, b) => a - b)
}

/**
 * Saving waits for a task or a message (a message alone is a reminder), every step's text, and a valid future
 * time (the host's preview is the check) unless an event starts the routine.
 */
export function canSaveRoutine(form: {
  busy: boolean
  previewLoading: boolean
  preview: number[]
  name: string
  prompt: string
  message?: string
  steps?: RoutineStep[]
  /** Started by requests, new items or a connector's events rather than a clock, so there is no time to check. */
  untimed?: boolean
}): boolean {
  const timed = form.untimed || (!form.previewLoading && form.preview.length > 0)
  const stepsWritten = (form.steps ?? []).every((step) => stepText(step).trim())
  const prompt = !!form.prompt.trim()
  const work = prompt || (!!form.message?.trim() && !form.steps?.length)
  return !form.busy && timed && work && stepsWritten
}

/** The name a routine saves under: the one written, else the first line of its task, shortened. */
export function routineNameFor(input: {
  name: string
  prompt: string
  message?: string
  steps?: RoutineStep[]
}): string {
  const written = input.name.trim()
  if (written) return written
  const source =
    input.prompt.trim() || input.message?.trim() || (input.steps ?? []).map(stepText).find((x) => x.trim()) || ''
  const line = source.split('\n')[0]!.trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

/** Soonest next run first; routines with nothing upcoming go last. */
export function byNextRun(routines: Routine[]): Routine[] {
  return [...routines].sort((x, y) => (x.nextRunAt ?? Infinity) - (y.nextRunAt ?? Infinity))
}

export const isProblemRun = (status: string) => status === 'failed' || status === 'interrupted'

type Say = (text: string, values?: TranslationValues) => string

/**
 * A run's time short enough for a row's end or a chip, in the routine's zone: "Today 18:00", "Tomorrow 09:00", the
 * weekday within the coming week ("Fri 16:00"), then the date ("12 Mar 09:00").
 */
export function shortRunTime(
  at: number,
  zone: string,
  say: Say,
  locale: string,
  now: DateTime = DateTime.now(),
): string {
  const when = DateTime.fromMillis(at, { zone, locale })
  const days = Math.round(when.startOf('day').diff(now.setZone(zone).startOf('day'), 'days').days)
  const time = when.toFormat('HH:mm')
  if (days === 0) return say('Today {time}', { time })
  if (days === 1) return say('Tomorrow {time}', { time })
  if (days > 1 && days < 7) return `${when.toFormat('ccc')} ${time}`
  return when.toFormat('d LLL HH:mm')
}

/** What a routine's row says at its end: whether it is off, what starts it, or when it runs next. */
export function routineNextLabel(routine: Routine, say: Say, locale: string, now: DateTime = DateTime.now()): string {
  if (routine.state === 'paused') return say('Paused')
  if (routine.state === 'completed') return say('Completed')
  if (routine.rule.kind === 'webhook') return say('On request')
  if (routine.rule.kind === 'forge') return say('On GitHub')
  if (routine.rule.kind === 'checks') return say('On CI')
  return routine.nextRunAt === null
    ? say('No upcoming run')
    : shortRunTime(routine.nextRunAt, routine.timezone, say, locale, now)
}

/** A run's state as a label beside its glyph; English copy, looked up with `t()`. */
export const RUN_LABELS: Record<RoutineRun['status'], string> = {
  queued: 'Queued',
  running: 'Running',
  'needs-input': 'Needs input',
  completed: 'Completed',
  failed: 'Failed',
  missed: 'Missed',
  interrupted: 'Interrupted',
  cancelled: 'Cancelled',
}

/**
 * The mark leading a routine's row: its last run's glyph while that run is under way or waits on the person, otherwise
 * what starts it (a request, GitHub, or the clock).
 */
export function routineLead(
  routine: Pick<Routine, 'rule'>,
  lastRun: Pick<RoutineRun, 'status'> | undefined,
): 'running' | 'needs-you' | 'webhook' | 'forge' | 'checks' | 'schedule' {
  if (lastRun?.status === 'running') return 'running'
  if (lastRun?.status === 'needs-input') return 'needs-you'
  if (routine.rule.kind === 'webhook') return 'webhook'
  if (routine.rule.kind === 'forge') return 'forge'
  if (routine.rule.kind === 'checks') return 'checks'
  return 'schedule'
}

/**
 * When a routine runs, in a line: "Weekdays at 08:30", "Every 4 hours", "Day 1 of each month at 09:00". A one-time
 * routine says only "Once", since its card already shows the moment as its next run. `say` translates, and `dayName`
 * names an ISO weekday (1 is Monday) in the reader's language.
 */
export function describeRule(rule: RoutineRule, say: Say, dayName: (day: number) => string): string {
  switch (rule.kind) {
    case 'once':
      return say('Once')
    case 'timing':
      return describeTiming(rule, say, currentLanguage())
    case 'webhook':
      return rule.source === 'generic'
        ? say('When a request arrives')
        : say('When {0} sends a request', { 0: SOURCE_DEFAULTS[rule.source].label })
    case 'forge':
      return say(FORGE_LABELS[rule.event])
    case 'connector':
      return describeConnector(rule, say)
    case 'checks':
      return describeChecks(rule, say)
    case 'daily':
      return say('Every day at {time}', { time: rule.time })
    case 'monthly':
      return say('Day {day} of each month at {time}', { day: rule.day, time: rule.time })
    case 'weekly': {
      const days = [...new Set(rule.weekdays)].sort((a, b) => a - b)
      if (days.length === 7) return say('Every day at {time}', { time: rule.time })
      if (days.join() === '1,2,3,4,5') return say('Weekdays at {time}', { time: rule.time })
      if (days.join() === '6,7') return say('Weekends at {time}', { time: rule.time })
      return say('{days} at {time}', { days: days.map(dayName).join(', '), time: rule.time })
    }
    case 'interval': {
      const every = (unit: number, one: string, many: string) =>
        rule.minutes === unit ? say(one) : say(many, { count: rule.minutes / unit })
      if (rule.minutes % 10080 === 0) return every(10080, 'Every week', 'Every {count} weeks')
      if (rule.minutes % 1440 === 0) return every(1440, 'Every day', 'Every {count} days')
      if (rule.minutes % 60 === 0) return every(60, 'Every hour', 'Every {count} hours')
      return say('Every {count} minutes', { count: rule.minutes })
    }
  }
}
