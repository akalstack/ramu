import { describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import type { TimingRule } from '@ramu/shared/types'
import { describeTiming } from '@ramu/shared/timingWords'
import { translate } from '@ramu/shared/i18n'
import { nextTiming, nextTimingEvent, timingRuleSchema, upcomingTimings } from '../src/background/timing'

const zone = 'Asia/Jakarta'
const local = (ms: number) => DateTime.fromMillis(ms, { zone }).toFormat('ccc yyyy-MM-dd HH:mm')
const after = (iso: string) => DateTime.fromISO(iso, { zone }).toMillis()
const rule = (fields: Partial<TimingRule>): TimingRule =>
  timingRuleSchema.parse({
    kind: 'timing',
    every: { unit: 'day', count: 1 },
    start: '2026-12-01T00:00:00+07:00',
    ...fields,
  }) as TimingRule

describe('timing rules', () => {
  it('fires every working day at two times, skipping Wednesday', () => {
    const r = rule({ workingDays: true, times: ['15:00', '09:00'], exceptWeekdays: [3] })
    const times = upcomingTimings(r, zone, after('2026-12-22T10:00'), 5)
    expect(times.map(local)).toEqual([
      'Tue 2026-12-22 15:00',
      'Thu 2026-12-24 09:00',
      'Thu 2026-12-24 15:00',
      'Fri 2026-12-25 09:00',
      'Fri 2026-12-25 15:00',
    ])
  })

  it('runs a saved rule that still says skipHolidays on every Monday to Friday, public holidays included', () => {
    const saved = rule({ workingDays: true, skipHolidays: true, times: ['09:00'] })
    expect(upcomingTimings(saved, zone, after('2026-12-24T10:00'), 4).map(local)).toEqual([
      'Fri 2026-12-25 09:00',
      'Mon 2026-12-28 09:00',
      'Tue 2026-12-29 09:00',
      'Wed 2026-12-30 09:00',
    ])
    const month = rule({ every: { unit: 'month', count: 1 }, lastWorkingDay: true, skipHolidays: true })
    expect(local(nextTiming(month, zone, after('2026-12-01T00:00'))!)).toBe('Thu 2026-12-31 09:00')
  })

  it('finds the last Friday of a month that has five Fridays', () => {
    const r = rule({ every: { unit: 'month', count: 1 }, nthWeekdays: [{ nth: -1, day: 5 }], times: ['10:00'] })
    // January 2027 has five Fridays: the 1st, 8th, 15th, 22nd and 29th.
    expect(local(nextTiming(r, zone, after('2026-12-31T00:00'))!)).toBe('Fri 2027-01-29 10:00')
    expect(local(nextTiming(r, zone, after('2026-12-01T00:00'))!)).toBe('Fri 2026-12-25 10:00')
  })

  it('finds the second Tuesday, the last working day and named months', () => {
    const second = rule({ every: { unit: 'month', count: 1 }, nthWeekdays: [{ nth: 2, day: 2 }] })
    expect(local(nextTiming(second, zone, after('2026-12-01T00:00'))!)).toBe('Tue 2026-12-08 09:00')
    const lastWorking = rule({ every: { unit: 'month', count: 1 }, lastWorkingDay: true })
    // 31 January 2027 is a Sunday, so the last working day is Friday the 29th.
    expect(local(nextTiming(lastWorking, zone, after('2027-01-01T00:00'))!)).toBe('Fri 2027-01-29 09:00')
    const quarterly = rule({ every: { unit: 'year', count: 1 }, months: [3, 6, 9], monthDays: [25] })
    expect(upcomingTimings(quarterly, zone, after('2026-12-01T00:00'), 3).map(local)).toEqual([
      'Thu 2027-03-25 09:00',
      'Fri 2027-06-25 09:00',
      'Sat 2027-09-25 09:00',
    ])
  })

  it('keeps different times on different weekdays', () => {
    const r = rule({
      every: { unit: 'week', count: 1 },
      weekdays: [
        { day: 1, times: ['09:00'] },
        { day: 4, times: ['14:00'] },
      ],
    })
    expect(upcomingTimings(r, zone, after('2026-12-01T00:00'), 3).map(local)).toEqual([
      'Thu 2026-12-03 14:00',
      'Mon 2026-12-07 09:00',
      'Thu 2026-12-10 14:00',
    ])
  })

  it('stops after its count, at its end, and a day after an until-done reminder began', () => {
    const sixWeeks = rule({ every: { unit: 'week', count: 1 }, weekdays: [{ day: 2 }], limit: 2 })
    expect(upcomingTimings(sixWeeks, zone, after('2026-11-01T00:00'), 5).map(local)).toEqual([
      'Tue 2026-12-01 09:00',
      'Tue 2026-12-08 09:00',
    ])
    expect(nextTiming(sixWeeks, zone, after('2026-12-08T10:00'))).toBeNull()
    const ended = rule({ end: '2026-12-03T00:00:00+07:00' })
    expect(upcomingTimings(ended, zone, after('2026-11-30T00:00'), 5)).toHaveLength(2)
    const untilDone = rule({
      every: { unit: 'minute', count: 30 },
      start: '2026-12-01T09:00:00+07:00',
      untilDone: true,
    })
    expect(upcomingTimings(untilDone, zone, after('2026-12-01T08:00'), 100)).toHaveLength(49)
  })

  it('sends heads-ups before a time, skipping ones already past', () => {
    const r = rule({ every: { unit: 'week', count: 1 }, weekdays: [{ day: 5 }], times: ['16:00'], headsUp: [1440, 60] })
    const first = nextTimingEvent(r, zone, after('2026-12-01T00:00'))!
    expect([local(first.at), first.headsUp]).toEqual(['Thu 2026-12-03 16:00', 1440])
    const late = nextTimingEvent(r, zone, after('2026-12-04T15:30'))!
    expect([local(late.at), late.headsUp]).toEqual(['Fri 2026-12-04 16:00', null])
  })

  it('refuses repeats more often than every five minutes', () => {
    expect(() => rule({ every: { unit: 'minute', count: 2 } })).toThrow()
  })

  it('says the rule back in words', () => {
    const r = rule({ workingDays: true, times: ['09:00', '15:00'], exceptWeekdays: [3], limit: 6, headsUp: [1440] })
    expect(describeTiming(r)).toBe(
      'Every working day at 09:00 and 15:00, except Wednesday, 6 times, with a heads-up a day before',
    )
    expect(describeTiming(rule({ every: { unit: 'month', count: 1 }, nthWeekdays: [{ nth: -1, day: 5 }] }))).toBe(
      'Every month on the last Friday at 09:00',
    )
    expect(describeTiming(r, (text, values) => translate('id', text, values), 'id')).toContain(
      'Setiap hari kerja pukul 09:00 dan 15:00',
    )
  })
})
