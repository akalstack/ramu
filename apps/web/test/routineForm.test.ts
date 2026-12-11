import type { TranslationValues } from '@ramu/shared/i18n'
import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Routine, type RoutineRule } from '@ramu/shared/types'
import {
  RULE_KINDS,
  RUN_LABELS,
  byNextRun,
  canSaveRoutine,
  routineNameFor,
  defaultRoutineInput,
  threadRoutineInput,
  describeRule,
  isProblemRun,
  onceIso,
  onceLocalValue,
  presetOf,
  routineLead,
  routineNextLabel,
  ruleForKind,
  setWeekday,
  shortRunTime,
  splitList,
  triggerChoices,
  triggerValue,
} from '../src/routines/routineForm'
import { WEBHOOK_PRESETS, webhookRule } from '@ramu/shared/webhooks'
import { indonesian } from '@ramu/shared/locales/id'
import { forgeRule } from '@ramu/shared/forgeTriggers'

const zone = 'Asia/Jakarta' // UTC+7, no daylight saving
const now = DateTime.fromISO('2026-10-18T10:00:00', { zone })

describe('new routine defaults', () => {
  it('starts daily at nine in the open thread project, or in no project', () => {
    const input = defaultRoutineInput(DEFAULT_AGENT_SETTINGS, zone, 'p1')
    expect(input).toMatchObject({
      projectId: 'p1',
      timezone: zone,
      rule: { kind: 'daily', time: '09:00' },
      missedPolicy: 'latest',
    })
    expect(input.name).toBe('')
    expect(defaultRoutineInput(DEFAULT_AGENT_SETTINGS, zone, null).projectId).toBe(NO_PROJECT)
  })
})

describe('one-time routines', () => {
  it('shows the routine time in its own zone, or an hour from now for a new one', () => {
    expect(onceLocalValue({ kind: 'once', at: '2026-10-20T02:30:00.000Z' }, zone, now)).toBe('2026-10-20T09:30')
    expect(onceLocalValue(undefined, zone, now)).toBe('2026-10-18T11:00')
    expect(onceLocalValue({ kind: 'daily', time: '09:00' }, zone, now)).toBe('2026-10-18T11:00')
  })
  it('reads the picked wall-clock time in the routine zone and keeps unparsable text', () => {
    expect(onceIso('2026-10-20T09:30', zone)).toBe('2026-10-20T09:30:00.000+07:00')
    expect(onceIso('not a date', zone)).toBe('not a date')
  })
})

describe('changing the frequency', () => {
  it('offers every frequency', () => {
    expect([...RULE_KINDS].sort()).toEqual(['daily', 'interval', 'monthly', 'once', 'webhook', 'weekly'])
  })
  it('builds a sensible starting rule for each kind', () => {
    expect(ruleForKind('daily', '', zone, now)).toEqual({ kind: 'daily', time: '09:00' })
    expect(ruleForKind('weekly', '', zone, now)).toEqual({ kind: 'weekly', time: '09:00', weekdays: [1, 2, 3, 4, 5] })
    expect(ruleForKind('monthly', '', zone, now)).toEqual({ kind: 'monthly', time: '09:00', day: 1 })
    expect(ruleForKind('once', '2026-10-20T09:30', zone, now)).toEqual({
      kind: 'once',
      at: '2026-10-20T09:30:00.000+07:00',
    })
    const interval = ruleForKind('interval', '', zone, now)
    expect(interval).toMatchObject({ kind: 'interval', minutes: 60 })
    expect(DateTime.fromISO((interval as { anchor: string }).anchor).toMillis()).toBe(now.plus({ hours: 1 }).toMillis())
  })
})

describe('weekdays', () => {
  it('adds and removes days in week order without duplicates', () => {
    expect(setWeekday([1, 3], 2, true)).toEqual([1, 2, 3])
    expect(setWeekday([1, 2, 3], 2, true)).toEqual([1, 2, 3])
    expect(setWeekday([1, 2, 3], 2, false)).toEqual([1, 3])
    expect(setWeekday([1], 1, false)).toEqual([])
  })
})

describe('naming', () => {
  it('keeps a written name and otherwise uses the first line of the task, shortened', () => {
    expect(routineNameFor({ name: ' Mine ', prompt: 'x' })).toBe('Mine')
    expect(routineNameFor({ name: '', prompt: 'Check the repo\nthen report' })).toBe('Check the repo')
    expect(routineNameFor({ name: '', prompt: '', message: 'Stand up' })).toBe('Stand up')
    expect(routineNameFor({ name: '', prompt: 'a'.repeat(100) })).toHaveLength(58)
  })
})

describe('saving', () => {
  const ready = { busy: false, previewLoading: false, preview: [1], name: 'Morning check', prompt: 'Review the repo' }
  it('needs a prompt and a valid upcoming run, not a name', () => {
    expect(canSaveRoutine(ready)).toBe(true)
    expect(canSaveRoutine({ ...ready, name: '  ' })).toBe(true)
    expect(canSaveRoutine({ ...ready, prompt: '' })).toBe(false)
    expect(canSaveRoutine({ ...ready, preview: [] })).toBe(false)
  })
  it('waits for every step to be written', () => {
    expect(canSaveRoutine({ ...ready, steps: [{ kind: 'check', command: 'pnpm test' }] })).toBe(true)
    expect(canSaveRoutine({ ...ready, steps: [{ kind: 'approve', question: ' ' }] })).toBe(false)
  })
  it('saves a reminder with only a message, but steps still need a prompt', () => {
    expect(canSaveRoutine({ ...ready, prompt: '', message: 'Standup in 10' })).toBe(true)
    expect(canSaveRoutine({ ...ready, prompt: '', message: ' ' })).toBe(false)
    expect(
      canSaveRoutine({ ...ready, prompt: '', message: 'Standup', steps: [{ kind: 'check', command: 'pnpm test' }] }),
    ).toBe(false)
  })
  it('waits while saving or while the preview loads', () => {
    expect(canSaveRoutine({ ...ready, busy: true })).toBe(false)
    expect(canSaveRoutine({ ...ready, previewLoading: true })).toBe(false)
  })
})

describe('the routine list', () => {
  const entry = (id: string, nextRunAt: number | null) => ({ id, nextRunAt }) as Routine
  it('lists the soonest run first and routines with nothing upcoming last, without changing the input', () => {
    const input = [entry('late', 30), entry('none', null), entry('soon', 10)]
    expect(byNextRun(input).map((s) => s.id)).toEqual(['soon', 'late', 'none'])
    expect(input.map((s) => s.id)).toEqual(['late', 'none', 'soon'])
  })
  it('marks failed and interrupted runs as problems', () => {
    expect(isProblemRun('failed')).toBe(true)
    expect(isProblemRun('interrupted')).toBe(true)
    expect(isProblemRun('completed')).toBe(false)
    expect(isProblemRun('missed')).toBe(false)
  })

  // Translation left out: the keys are the English copy, with their values filled in.
  const say = (text: string, values: TranslationValues = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]))
  const at = (iso: string) => DateTime.fromISO(iso, { zone }).toMillis()

  it('says a run time as today, tomorrow, the weekday within a week, then the date', () => {
    // `now` is Sunday 18 October 2026, 10:00 in Jakarta.
    const short = (iso: string) => shortRunTime(at(iso), zone, say, 'en', now)
    expect(short('2026-10-18T18:00')).toBe('Today 18:00')
    expect(short('2026-10-19T02:00')).toBe('Tomorrow 02:00')
    expect(short('2026-10-23T16:00')).toBe('Fri 16:00')
    expect(short('2026-10-25T09:00')).toBe('25 Oct 09:00')
  })

  it('ends a row with why a routine will not run, what starts it, or its next time', () => {
    const base = { state: 'active', timezone: zone, nextRunAt: at('2026-10-19T09:00'), rule: { kind: 'daily' } }
    const label = (routine: object) => routineNextLabel({ ...base, ...routine } as Routine, say, 'en', now)
    expect(label({})).toBe('Tomorrow 09:00')
    expect(label({ state: 'paused' })).toBe('Paused')
    expect(label({ state: 'completed' })).toBe('Completed')
    expect(label({ rule: webhookRule(WEBHOOK_PRESETS[0]!) })).toBe('On request')
    expect(label({ rule: forgeRule('issue-opened') })).toBe('On GitHub')
    expect(label({ nextRunAt: null })).toBe('No upcoming run')
  })

  it('names every run state with a label that has an Indonesian entry', () => {
    for (const label of Object.values(RUN_LABELS)) expect(Object.hasOwn(indonesian, label), label).toBe(true)
  })

  it('leads a row with a run under way or waiting, otherwise with what starts the routine', () => {
    const daily = { rule: { kind: 'daily', time: '09:00' } } as Routine
    expect(routineLead(daily, { status: 'running' })).toBe('running')
    expect(routineLead(daily, { status: 'needs-input' })).toBe('needs-you')
    expect(routineLead(daily, { status: 'failed' })).toBe('schedule')
    expect(routineLead(daily, undefined)).toBe('schedule')
    expect(routineLead({ rule: forgeRule('issue-opened') }, undefined)).toBe('forge')
    expect(routineLead({ rule: webhookRule(WEBHOOK_PRESETS[0]!) }, { status: 'completed' })).toBe('webhook')
  })
})

describe('webhook routines', () => {
  it('start from the first preset, signed the way its sender signs', () => {
    const rule = ruleForKind('webhook', '', zone, now)
    expect(rule).toMatchObject({ kind: 'webhook', source: 'github', signature: { header: 'x-hub-signature-256' } })
    expect(presetOf(rule as ReturnType<typeof webhookRule>)?.id).toBe(WEBHOOK_PRESETS[0]!.id)
  })
  it('stop naming a preset once its filters change', () => {
    const rule = webhookRule(WEBHOOK_PRESETS[0]!)
    expect(presetOf({ ...rule, filters: [] })).toBeNull()
  })
  it('save without an upcoming time, and read a typed list', () => {
    const form = { busy: false, previewLoading: false, preview: [], name: 'Fix CI', prompt: 'Fix it' }
    expect(canSaveRoutine(form)).toBe(false)
    expect(canSaveRoutine({ ...form, untimed: true })).toBe(true)
    expect(splitList(' opened, ,reopened ')).toEqual(['opened', 'reopened'])
  })
})

describe('new issue and pull request routines', () => {
  it('are offered only for a project with a repository on GitHub, and say why otherwise', () => {
    const forge = (github: boolean) => triggerChoices(github).filter((choice) => choice.value.startsWith('forge:'))
    expect(forge(true)).toEqual([
      { value: 'forge:issue-opened', label: 'When a new issue is opened', disabled: false },
      { value: 'forge:pull-request-opened', label: 'When a new pull request is opened', disabled: false },
    ])
    expect(forge(false).every((choice) => choice.disabled && choice.label.includes('needs a GitHub repository'))).toBe(
      true,
    )
    expect(
      triggerChoices(false).filter(
        (choice) => !choice.disabled && !choice.value.startsWith('connector:') && choice.value !== 'checks',
      ),
    ).toHaveLength(RULE_KINDS.length)
  })
  it('offer "When a check fails" whatever the host, and describe it by its branches', () => {
    expect(triggerChoices(false).find((choice) => choice.value === 'checks')).toEqual({
      value: 'checks',
      label: 'When a check fails',
      disabled: false,
    })
    const say = (text: string, values: Record<string, unknown> = {}) =>
      text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]))
    expect(describeRule({ kind: 'checks', targets: [], myPullRequests: true }, say, String)).toBe(
      'When a check fails on the default branch or my pull requests',
    )
    expect(
      describeRule(
        { kind: 'checks', targets: [{ repo: 'acme/app', branch: 'release' }], myPullRequests: false },
        say,
        String,
      ),
    ).toBe('When a check fails on acme/app@release')
  })
  it("offer connector events, and keep a custom timing listed only while it is the routine's", () => {
    expect(triggerChoices(true).map((choice) => choice.value)).toContain('connector:issue-assigned')
    expect(triggerChoices(true).some((choice) => choice.value === 'timing')).toBe(false)
    const timing: RoutineRule = {
      kind: 'timing',
      every: { unit: 'day', count: 1 },
      start: '2026-12-01T00:00:00+07:00',
      times: [],
    }
    expect(triggerChoices(true, timing)[0]).toEqual({ value: 'timing', label: 'Custom timing', disabled: false })
    expect(triggerValue({ kind: 'connector', event: 'review-requested' })).toBe('connector:review-requested')
  })
  it('pick their own choice back out of a saved rule', () => {
    expect(triggerValue(forgeRule('pull-request-opened'))).toBe('forge:pull-request-opened')
    expect(triggerValue({ kind: 'daily', time: '09:00' })).toBe('daily')
  })
})

describe('describeRule', () => {
  // Translation left out: the keys are the English copy, with their values filled in.
  const say = (text: string, values: TranslationValues = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]))
  const day = (n: number) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][n - 1]!
  const line = (rule: Parameters<typeof describeRule>[0]) => describeRule(rule, say, day)

  it('names the days a weekly routine runs', () => {
    expect(line({ kind: 'weekly', time: '08:30', weekdays: [5, 1, 2, 3, 4] })).toBe('Weekdays at 08:30')
    expect(line({ kind: 'weekly', time: '10:00', weekdays: [6, 7] })).toBe('Weekends at 10:00')
    expect(line({ kind: 'weekly', time: '09:00', weekdays: [3, 1, 1] })).toBe('Mon, Wed at 09:00')
    expect(line({ kind: 'weekly', time: '07:00', weekdays: [1, 2, 3, 4, 5, 6, 7] })).toBe('Every day at 07:00')
  })

  it('reads an interval in its largest whole unit', () => {
    const anchor = '2026-11-01T00:00:00+07:00'
    expect(line({ kind: 'interval', minutes: 45, anchor })).toBe('Every 45 minutes')
    expect(line({ kind: 'interval', minutes: 60, anchor })).toBe('Every hour')
    expect(line({ kind: 'interval', minutes: 240, anchor })).toBe('Every 4 hours')
    expect(line({ kind: 'interval', minutes: 2880, anchor })).toBe('Every 2 days')
    expect(line({ kind: 'interval', minutes: 10080, anchor })).toBe('Every week')
  })

  it('describes the other kinds', () => {
    expect(line({ kind: 'daily', time: '01:00' })).toBe('Every day at 01:00')
    expect(line({ kind: 'monthly', time: '09:00', day: 1 })).toBe('Day 1 of each month at 09:00')
    expect(line({ kind: 'once', at: '2026-12-01T10:00:00+07:00' })).toBe('Once')
    const preset = (source: string) => webhookRule(WEBHOOK_PRESETS.find((entry) => entry.source === source)!)
    expect(line(preset('github'))).toBe('When GitHub sends a request')
    expect(line(preset('generic'))).toBe('When a request arrives')
    expect(line(forgeRule('issue-opened'))).toBe('When a new issue is opened')
    expect(line({ kind: 'connector', event: 'issue-assigned' })).toBe('When an issue is assigned to me')
    // One tracker is named, by its own name, or by a plugin's issue source id.
    expect(line({ kind: 'connector', event: 'issue-assigned', tracker: 'jira' })).toBe(
      'When an issue in Jira is assigned to me',
    )
    expect(line({ kind: 'connector', event: 'issue-assigned', tracker: 'connector:shortcut' })).toBe(
      'When an issue in shortcut is assigned to me',
    )
  })
})

describe('a routine set on a thread', () => {
  it('is named after the thread and sends each run into it, in its project and checkout', () => {
    const input = threadRoutineInput(DEFAULT_AGENT_SETTINGS, 'Asia/Jakarta', {
      id: 't1',
      title: 'Release checks',
      projectId: 'p1',
      workspaceId: 'w1',
    })
    expect(input).toMatchObject({
      name: 'Release checks',
      prompt: '',
      projectId: 'p1',
      workspaceId: 'w1',
      sourceTaskId: 't1',
      targetTaskId: 't1',
      rule: { kind: 'daily', time: '09:00' },
    })
  })
})
