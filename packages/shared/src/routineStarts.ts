// How a new routine is filled in one choice, on the desktop and the phone: the templates the form offers (Ramu's own
// and installed plugins'), whether each can be used on the host yet, applying one without losing what the person wrote,
// and the events "When something happens" lists. Pure, so both editors agree.
import { checkRule } from '@ramu/shared/checkTriggers'
import type { InstalledConnector } from './builtInConnectors'
import { FORGE_EVENTS, FORGE_STARTERS, forgeRule } from '@ramu/shared/forgeTriggers'
import type { PluginTrust } from './plugins'
import { stepText } from '@ramu/shared/routineSteps'
import type { RoutineTemplate } from './routineTemplates'
import {
  CONNECTOR_EVENTS,
  TRIGGER_PRESETS,
  connectorRule,
  untimedRule,
  type TriggerNeed,
  type TriggerState,
} from '@ramu/shared/routineTriggers'
import type { ConnectorEvent, ForgeEvent, HolidayNotice, RoutineInput, RoutineRule, RoutineStep } from './types'
import { WEBHOOK_PRESETS, webhookRule } from '@ramu/shared/webhooks'

/** A template as the routine form offers it: what it fills, and what must be connected before it can be used. */
export interface RoutineStart {
  id: string
  label: string
  description?: string
  /** A plugin's template, whose words read as its author wrote them; absent for Ramu's, which the editors translate. */
  plugin?: { name: string; trust: PluginTrust }
  needs: TriggerNeed | null
  /** Connectors its runs need signed in, by name. */
  connectors: string[]
  rule: RoutineRule
  name: string
  prompt: string
  readOnly?: boolean
}

const FORGE_START_LABELS: Record<ForgeEvent, string> = {
  'issue-opened': 'New issue opened',
  'pull-request-opened': 'New pull request opened',
}

/** Every template: the ready-made triggers, new issues and pull requests, then the host's own list. */
export function routineStarts(templates: readonly RoutineTemplate[]): RoutineStart[] {
  return [
    ...TRIGGER_PRESETS.map((preset) => ({ ...preset, connectors: [] })),
    ...FORGE_EVENTS.map((event) => ({
      id: event,
      label: FORGE_START_LABELS[event],
      needs: null,
      connectors: [],
      rule: forgeRule(event),
      ...FORGE_STARTERS[event],
    })),
    ...templates.map((template) => ({
      id: template.id,
      label: template.name,
      description: template.description,
      ...(template.from.kind === 'plugin' ? { plugin: { name: template.from.name, trust: template.from.trust } } : {}),
      needs: null,
      connectors: template.connectors,
      rule: template.rule,
      name: template.name,
      prompt: template.prompt,
      readOnly: template.readOnly,
    })),
  ]
}

/** Whether a connector is added, on, and signed in. */
const connectorReady = (connectors: readonly InstalledConnector[], name: string) =>
  connectors.some(
    (entry) =>
      entry.name === name &&
      entry.enabled &&
      (entry.accounts.some((account) => account.signedIn) ||
        entry.credentials.some((credential) => credential.state === 'saved') ||
        (!entry.accounts.length && !entry.credentials.length)),
  )

/** Where a template stands: usable, waiting for a connector (named when it is one by name), or not watched there yet. */
export type StartStanding = { state: 'ready' } | { state: 'connect'; connector?: string } | { state: 'not-watched' }

/**
 * `states` is null while unread or on an older host, when a trigger counts as not set up. `connected` is null when the
 * host's connectors cannot be read, when a template is left usable.
 */
export function startStanding(
  start: Pick<RoutineStart, 'needs' | 'connectors'>,
  states: Record<TriggerNeed, TriggerState> | null,
  connected: readonly InstalledConnector[] | null,
): StartStanding {
  if (start.needs) {
    const state = states?.[start.needs] ?? 'set-up'
    if (state === 'not-watched') return { state }
    if (state === 'set-up') return { state: 'connect' }
  }
  const missing = connected && start.connectors.find((name) => !connectorReady(connected, name))
  return missing ? { state: 'connect', connector: missing } : { state: 'ready' }
}

/** What the button that connects a trigger's need says, in English for the editors to translate. */
export const CONNECT_LABELS: Record<TriggerNeed, string> = {
  issues: 'Connect a tracker',
  github: 'Connect GitHub or GitLab',
  mail: 'Connect mail',
  calendar: 'Connect a calendar',
  slack: 'Connect Slack',
}

/** A template as applied: the form just before it and just after, which is what **Undo** works from. */
export interface AppliedStart {
  id: string
  before: RoutineInput
  after: RoutineInput
}

const FILLED = ['prompt', 'name', 'rule', 'readOnly', 'targetTaskId'] as const
export type FilledField = (typeof FILLED)[number]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The fields a template changed that still hold what it put there. */
export const filledFields = (input: RoutineInput, applied: AppliedStart): FilledField[] =>
  FILLED.filter(
    (field) => !same(applied.before[field], applied.after[field]) && same(input[field], applied.after[field]),
  )

/** The form without the template: what it filled goes back; what the person changed since stays. */
export function undoStart(input: RoutineInput, applied: AppliedStart): RoutineInput {
  const next: Record<string, unknown> = { ...input }
  for (const field of filledFields(input, applied)) {
    if (applied.before[field] === undefined) delete next[field]
    else next[field] = applied.before[field]
  }
  return next as unknown as RoutineInput
}

/** Whether applying a template would replace a task the person wrote, so the editor asks first. */
export const replacesTyped = (input: RoutineInput, start: RoutineStart, applied: AppliedStart | null) =>
  !!input.prompt.trim() && input.prompt !== start.prompt && input.prompt !== applied?.after.prompt

/**
 * A template filled into the form, in place of the one applied before: its task and timing, its name where the person
 * wrote none, and read-only where it reads what other people wrote.
 */
export function applyStart(input: RoutineInput, start: RoutineStart, applied: AppliedStart | null) {
  const before = applied ? undoStart(input, applied) : input
  const after: RoutineInput = {
    ...before,
    rule: start.rule,
    prompt: start.prompt,
    name: before.name.trim() ? before.name : start.name,
    ...(start.readOnly ? { readOnly: true, targetTaskId: null } : {}),
  }
  return { input: after, applied: { id: start.id, before, after } }
}

/** The two halves of **When**. */
export type WhenKind = 'schedule' | 'event'
export const whenKind = (rule: RoutineRule): WhenKind => (untimedRule(rule) ? 'event' : 'schedule')

const SERVICE_EVENTS = [
  { preset: 'sentry-new-issue', label: 'When Sentry reports a new error' },
  { preset: 'pagerduty-incident', label: 'When PagerDuty opens an incident' },
] as const

const FORGE_LABELS: Record<ForgeEvent, { label: string; without: string }> = {
  'issue-opened': {
    label: 'When a new issue is opened',
    without: 'When a new issue is opened (needs a GitHub repository)',
  },
  'pull-request-opened': {
    label: 'When a new pull request is opened',
    without: 'When a new pull request is opened (needs a GitHub repository)',
  },
}

/**
 * What can happen to start a routine, the common ones first. The new issue and pull request choices need a project
 * with a repository on GitHub, where there is something to look at.
 */
export function eventChoices(github: boolean): { value: string; label: string; disabled: boolean }[] {
  const connector = (event: ConnectorEvent) => ({
    value: `connector:${event}`,
    label: CONNECTOR_EVENTS[event].label,
    disabled: false,
  })
  return [
    connector('issue-assigned'),
    connector('review-requested'),
    { value: 'checks', label: 'When a check fails', disabled: false },
    ...SERVICE_EVENTS.map(({ preset, label }) => ({ value: `webhook:${preset}`, label, disabled: false })),
    ...FORGE_EVENTS.map((event) => ({
      value: `forge:${event}`,
      label: FORGE_LABELS[event][github ? 'label' : 'without'],
      disabled: !github,
    })),
    connector('mail-received'),
    connector('meeting-soon'),
    connector('slack-reaction'),
    { value: 'webhook', label: 'When a request arrives', disabled: false },
  ]
}

/** The choice a rule shows as in `eventChoices`; a Sentry or PagerDuty rule keeps its name while its filters match. */
export function eventValue(rule: RoutineRule): string {
  if (rule.kind === 'forge') return `forge:${rule.event}`
  if (rule.kind === 'connector') return `connector:${rule.event}`
  if (rule.kind !== 'webhook') return rule.kind
  const service = SERVICE_EVENTS.find(({ preset }) => {
    const found = WEBHOOK_PRESETS.find((entry) => entry.id === preset)!
    return found.source === rule.source && same(found.filters, rule.filters)
  })
  return service ? `webhook:${service.preset}` : 'webhook'
}

/** The rule a choice in `eventChoices` starts with. */
export function eventRule(value: string): RoutineRule {
  const [kind, name] = value.split(':')
  if (kind === 'connector') return connectorRule(name as ConnectorEvent)
  if (kind === 'forge') return forgeRule(name as ForgeEvent)
  if (kind === 'checks') return checkRule()
  return webhookRule(WEBHOOK_PRESETS.find((preset) => preset.id === name) ?? WEBHOOK_PRESETS[0]!)
}

/** The name a routine saves under: the one written, else the first line of its task, shortened. */
export function routineNameFor(input: {
  name: string
  prompt: string
  message?: string
  steps?: RoutineStep[]
  holidayNotice?: HolidayNotice
}): string {
  const written = input.name.trim()
  if (written) return written
  if (input.holidayNotice) return 'Tanggal merah'
  const source =
    input.prompt.trim() || input.message?.trim() || (input.steps ?? []).map(stepText).find((x) => x.trim()) || ''
  const line = source.split('\n')[0]!.trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}
