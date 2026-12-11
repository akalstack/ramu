import type { TranslationValues } from '../src/i18n'
import { describe, expect, it } from 'vitest'
import {
  trackerChoices,
  TRIGGER_PRESETS,
  applyPreset,
  asTiming,
  asksWhichTimes,
  connectorRule,
  estimateWords,
  filterRoutines,
  headsUpWords,
  isReminder,
  limitText,
  ruleNeeds,
  setHeadsUp,
  untilDone,
  untimedRule,
  withLimit,
} from '../src/routineTriggers'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Routine, type RoutineInput, type TimingRule } from '../src/types'

const say = (text: string, values: TranslationValues = {}) =>
  text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]))
const blank: RoutineInput = {
  name: '',
  prompt: '',
  projectId: NO_PROJECT,
  timezone: 'Asia/Jakarta',
  rule: { kind: 'daily', time: '09:00' },
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
}
const preset = (id: string) => TRIGGER_PRESETS.find((entry) => entry.id === id)!

describe('trigger presets', () => {
  it('offers every trigger the plan names, each saying what it needs', () => {
    expect(TRIGGER_PRESETS.map((entry) => [entry.id, entry.needs])).toEqual([
      ['issue-assigned', 'issues'],
      ['review-requested', 'github'],
      ['check-failed', null],
      ['nightly-dependency-check', null],
      ['new-mail', 'mail'],
      ['before-meeting', 'calendar'],
      ['slack-reaction', 'slack'],
      ['sentry-error', null],
      ['pagerduty-incident', null],
    ])
    expect(preset('sentry-error').rule).toMatchObject({ kind: 'webhook', source: 'sentry' })
    expect(preset('check-failed').rule).toEqual({ kind: 'checks', targets: [], myPullRequests: true })
    expect(preset('pagerduty-incident').rule).toMatchObject({
      kind: 'webhook',
      signature: { header: 'x-pagerduty-signature', prefix: 'v1=' },
      filters: [{ path: 'body.event.event_type', op: 'equals', value: 'incident.triggered' }],
    })
    for (const entry of TRIGGER_PRESETS)
      expect(ruleNeeds(entry.rule)).toBe(entry.rule.kind === 'connector' ? entry.needs : null)
  })

  it('fills only what the person has not written, and makes mail and calendar routines read-only', () => {
    const issues = applyPreset(blank, preset('issue-assigned'))
    expect(issues).toMatchObject({
      rule: { kind: 'connector', event: 'issue-assigned' },
      name: 'Work on issues assigned to me',
    })
    expect(issues.readOnly).toBeUndefined()
    const mine = applyPreset({ ...blank, name: 'Mine', prompt: 'My prompt' }, preset('new-mail'))
    expect(mine).toMatchObject({ name: 'Mine', prompt: 'My prompt', readOnly: true, targetTaskId: null })
  })

  it('keeps only the options a connector event reads', () => {
    expect(connectorRule('slack-reaction', { emoji: ':eyes:' })).toEqual({
      kind: 'connector',
      event: 'slack-reaction',
      emoji: 'eyes',
    })
    expect(connectorRule('meeting-soon')).toEqual({ kind: 'connector', event: 'meeting-soon', minutesBefore: 15 })
    expect(connectorRule('review-requested', { match: 'x' })).toEqual({ kind: 'connector', event: 'review-requested' })
    expect(connectorRule('issue-assigned', { tracker: 'jira', emoji: 'eyes' })).toEqual({
      kind: 'connector',
      event: 'issue-assigned',
      tracker: 'jira',
    })
    expect(connectorRule('mail-received', { tracker: 'jira' })).toEqual({
      kind: 'connector',
      event: 'mail-received',
      match: '',
    })
    expect(untimedRule(connectorRule('review-requested'))).toBe(true)
    expect(untimedRule({ kind: 'daily', time: '09:00' })).toBe(false)
  })
})

describe('reminder timing', () => {
  const start = '2026-12-01T08:00:00.000+07:00'
  it('carries clock rules over to the same times as a timing rule', () => {
    expect(asTiming({ kind: 'weekly', time: '10:00', weekdays: [1, 3] }, start)).toEqual({
      kind: 'timing',
      every: { unit: 'week', count: 1 },
      start,
      times: ['10:00'],
      weekdays: [{ day: 1 }, { day: 3 }],
    })
    expect(asTiming({ kind: 'once', at: '2026-12-02T09:30:00+07:00' }, start)).toMatchObject({
      times: ['09:30'],
      limit: 1,
    })
    expect(asTiming({ kind: 'interval', minutes: 120, anchor: start }, start)).toMatchObject({
      every: { unit: 'hour', count: 2 },
    })
    expect(asTiming(connectorRule('review-requested'), start)).toBeNull()
  })

  it('adds and removes heads-ups, earliest first', () => {
    const rule = asTiming({ kind: 'daily', time: '09:00' }, start)!
    const both = setHeadsUp(setHeadsUp(rule, 60, true), 1440, true)
    expect(both.headsUp).toEqual([1440, 60])
    expect(setHeadsUp(setHeadsUp(both, 60, false), 1440, false)).not.toHaveProperty('headsUp')
    expect(headsUpWords(1440)).toEqual({ text: '1 day before', count: 1 })
    expect(say(headsUpWords(120).text, { count: headsUpWords(120).count })).toBe('2 hours before')
  })

  it('repeats every 30 minutes from the next time until done', () => {
    const rule = asTiming({ kind: 'daily', time: '09:00' }, start)!
    const done: TimingRule = untilDone({ ...rule, headsUp: [10] }, '2026-12-01T09:00:00.000+07:00')
    expect(done).toEqual({
      kind: 'timing',
      every: { unit: 'minute', count: 30 },
      start: '2026-12-01T09:00:00.000+07:00',
      times: [],
      headsUp: [10],
      untilDone: true,
    })
  })
})

describe('the monthly limit and its estimate', () => {
  it('is typed in dollars on a login that pays per token and as a share of the plan otherwise', () => {
    expect(withLimit(blank, '25', true).limit).toEqual({ usd: 25 })
    expect(withLimit(blank, '3', false).limit).toEqual({ planPercent: 3 })
    expect(withLimit({ ...blank, limit: { usd: 5 } }, '', true)).not.toHaveProperty('limit')
    expect(limitText({ ...blank, limit: { usd: 5 } }, true)).toBe('5')
    expect(limitText({ ...blank, limit: { usd: 5 } }, false)).toBe('')
  })

  it('says how often it runs and what a month comes to, never in dollars on a subscription', () => {
    const base = { runsPerMonth: 22, billed: true, perRun: null, free: false }
    expect(estimateWords(base, say)).toBe('About 22 runs a month. The cost shows once it has run.')
    expect(estimateWords({ ...base, perRun: { usd: 0.5, planPercent: 0 } }, say)).toBe(
      'About 22 runs a month. About $11.00 a month.',
    )
    expect(estimateWords({ ...base, billed: false, perRun: { usd: 0.5, planPercent: 0.25 } }, say)).toBe(
      "About 22 runs a month. About 5.5% of the plan's weekly limit a month.",
    )
    expect(estimateWords({ ...base, runsPerMonth: null }, say)).toContain('when the event happens')
    expect(estimateWords({ ...base, free: true }, say)).toBe('A message alone makes no model call.')
  })
})

describe('reminders', () => {
  const routine = (fields: Partial<Routine>) =>
    ({ ...blank, id: 'r', state: 'active', nextRunAt: null, createdAt: 0, ...fields }) as Routine
  it('are routines with a message, listed under their own filter', () => {
    const list = [routine({ id: 'work', prompt: 'Do it' }), routine({ id: 'ping', message: 'Standup' })]
    expect(filterRoutines(list, 'reminders').map((entry) => entry.id)).toEqual(['ping'])
    expect(filterRoutines(list, 'all')).toHaveLength(2)
    expect(isReminder({ message: '  ' })).toBe(false)
  })

  it('ask which times only when a repeating reminder’s times change', () => {
    const standup = routine({ message: 'Standup' })
    expect(asksWhichTimes(standup, { ...standup, rule: { kind: 'daily', time: '10:00' } })).toBe(true)
    expect(asksWhichTimes(standup, { ...standup, name: 'Renamed' })).toBe(false)
    expect(
      asksWhichTimes(routine({ prompt: 'Work' }), { ...blank, prompt: 'Work', rule: { kind: 'daily', time: '10:00' } }),
    ).toBe(false)
    const once = routine({ message: 'Once', rule: { kind: 'once', at: '2026-12-02T09:00:00+07:00' } })
    expect(asksWhichTimes(once, { ...once, rule: { kind: 'once', at: '2026-12-03T09:00:00+07:00' } })).toBe(false)
    expect(asksWhichTimes(undefined, standup)).toBe(false)
  })
})

describe('tracker choices for an issue assigned to me', () => {
  const jira = { id: 'jira', name: 'Jira' }
  const linear = { id: 'linear', name: 'Linear' }
  it('offers any tracker and each connected one, and nothing to choose with a single tracker', () => {
    expect(trackerChoices([jira, linear])).toEqual([
      { value: '', label: 'Any tracker' },
      { value: 'jira', label: 'Jira' },
      { value: 'linear', label: 'Linear' },
    ])
    expect(trackerChoices([jira])).toEqual([])
    expect(trackerChoices([])).toEqual([])
  })
  it('keeps the tracker a rule names after it is disconnected, so editing never drops it', () => {
    expect(trackerChoices([jira], 'connector:shortcut')).toEqual([
      { value: '', label: 'Any tracker' },
      { value: 'jira', label: 'Jira' },
      { value: 'connector:shortcut', label: 'shortcut' },
    ])
    expect(trackerChoices([jira], 'jira')).toEqual([
      { value: '', label: 'Any tracker' },
      { value: 'jira', label: 'Jira' },
    ])
  })
})
