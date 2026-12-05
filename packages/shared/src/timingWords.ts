import type { Language, TranslationValues } from './i18n'
import type { TimingRule } from './types/timing'

/** A weekday (1 Monday … 7 Sunday) or month (1-12) named in the reader's language. */
const named = (language: Language, part: 'weekday' | 'month', n: number) =>
  new Intl.DateTimeFormat(
    language,
    part === 'weekday' ? { weekday: 'long', timeZone: 'UTC' } : { month: 'long', timeZone: 'UTC' },
  ).format(
    // 2024-01-01 was a Monday, so day n of that week is weekday n; month n of 2024 is month n.
    part === 'weekday' ? Date.UTC(2024, 0, n) : Date.UTC(2024, n - 1, 1),
  )

/** Translates app copy written in English, filling `{name}` placeholders. */
export type Say = (text: string, values?: TranslationValues) => string
/** English, for callers without a translator (the phone's plain unit tests). */
export const english: Say = (text, values = {}) =>
  text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )

function list(say: Say, items: string[]): string {
  if (items.length < 2) return items.join('')
  return say('{rest} and {last}', { rest: items.slice(0, -1).join(', '), last: items.at(-1)! })
}

const NTH: Record<number, string> = {
  1: 'the first {day}',
  2: 'the second {day}',
  3: 'the third {day}',
  4: 'the fourth {day}',
  5: 'the fifth {day}',
  [-1]: 'the last {day}',
}

/**
 * A timing rule said back in plain words, so a misheard rule is caught at once: "Every working day at 09:00 and 15:00,
 * skipping public holidays, except Wednesday, 6 times". The next times are listed beside it by the caller.
 */
export function describeTiming(rule: TimingRule, say: Say = english, language: Language = 'en'): string {
  const day = (n: number) => named(language, 'weekday', n)
  const times = (values: string[]) => list(say, [...new Set(values.length ? values : ['09:00'])].sort())
  const { unit, count } = rule.every
  let head: string
  if (unit === 'minute' || unit === 'hour') {
    const minutes = unit === 'hour' ? count * 60 : count
    head =
      minutes % 60 === 0
        ? minutes === 60
          ? say('Every hour')
          : say('Every {count} hours', { count: minutes / 60 })
        : say('Every {count} minutes', { count: minutes })
  } else if (unit === 'day') {
    const base = rule.workingDays
      ? say('Every working day')
      : count === 1
        ? say('Every day')
        : say('Every {count} days', { count })
    head = say('{when} at {time}', { when: base, time: times(rule.times) })
  } else if (unit === 'week') {
    const days = rule.weekdays?.length ? rule.weekdays : []
    const ownTimes = days.some((d) => d.times?.length)
    const base = count === 1 ? say('Every week') : say('Every {count} weeks', { count })
    if (ownTimes)
      head = say('{when}: {days}', {
        when: base,
        days: list(
          say,
          days.map((d) => say('{day} at {time}', { day: day(d.day), time: times(d.times ?? rule.times) })),
        ),
      })
    else
      head = say('{when} on {days} at {time}', {
        when: base,
        days: days.length
          ? list(
              say,
              days.map((d) => day(d.day)),
            )
          : say('the same weekday'),
        time: times(rule.times),
      })
  } else {
    const positions = [
      ...(rule.monthDays ?? []).map((d) => (d === -1 ? say('the last day') : say('day {day}', { day: d }))),
      ...(rule.nthWeekdays ?? []).map((n) => say(NTH[n.nth]!, { day: day(n.day) })),
      ...(rule.lastWorkingDay ? [say('the last working day')] : []),
    ]
    const months = rule.months?.length
      ? list(
          say,
          rule.months.map((m) => named(language, 'month', m)),
        )
      : null
    const base =
      unit === 'year'
        ? count === 1
          ? say('Every year')
          : say('Every {count} years', { count })
        : count === 1
          ? say('Every month')
          : say('Every {count} months', { count })
    head = say('{when} on {days}', {
      when: base,
      days: positions.length ? list(say, positions) : say('the same day'),
    })
    if (months) head = say('{when} of {months}', { when: head, months })
    head = say('{when} at {time}', { when: head, time: times(rule.times) })
  }
  const extras: string[] = []
  if (rule.skipHolidays) extras.push(say('skipping public holidays'))
  if (rule.exceptWeekdays?.length) extras.push(say('except {days}', { days: list(say, rule.exceptWeekdays.map(day)) }))
  if (rule.exceptDates?.length) extras.push(say('except {days}', { days: list(say, rule.exceptDates) }))
  if (rule.limit) extras.push(rule.limit === 1 ? say('once') : say('{count} times', { count: rule.limit }))
  if (rule.end) extras.push(say('until {date}', { date: rule.end.slice(0, 10) }))
  if (rule.untilDone) extras.push(say('until you mark it done'))
  if (rule.headsUp?.length)
    extras.push(
      say('with a heads-up {offsets} before', {
        offsets: list(
          say,
          [...rule.headsUp]
            .sort((a, b) => b - a)
            .map((m) =>
              m % 1440 === 0
                ? m === 1440
                  ? say('a day')
                  : say('{count} days', { count: m / 1440 })
                : m % 60 === 0
                  ? m === 60
                    ? say('an hour')
                    : say('{count} hours', { count: m / 60 })
                  : say('{count} minutes', { count: m }),
            ),
        ),
      }),
    )
  return [head, ...extras].join(', ')
}
