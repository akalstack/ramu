import { translate, type Language } from '../i18n'
import { deviceClock, type Clock } from './deviceClock'

const CONVERSATION_PAUSE_MS = 30 * 60 * 1000

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function needsChatDate(at: number | undefined, previousAt: number | undefined): boolean {
  if (at === undefined || !Number.isFinite(at)) return false
  if (previousAt === undefined || !Number.isFinite(previousAt)) return true
  return !sameDay(new Date(at), new Date(previousAt)) || at - previousAt >= CONVERSATION_PAUSE_MS
}

/** The day `at` falls on: Today, Yesterday (`named`), or its date, with the year when it is not this one. */
export function formatChatDay(
  at: number,
  now: number,
  language: Language,
  clock: Clock = deviceClock(language),
): { day: string; named: boolean } {
  const date = new Date(at),
    today = new Date(now),
    yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (sameDay(date, today)) return { day: translate(language, 'Today'), named: true }
  if (sameDay(date, yesterday)) return { day: translate(language, 'Yesterday'), named: true }
  return {
    day: date.toLocaleDateString(clock.locale, {
      month: 'short',
      day: 'numeric',
      ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
    }),
    named: false,
  }
}

export function formatChatDate(
  at: number,
  now = Date.now(),
  language: Language = 'en',
  clock: Clock = deviceClock(language),
): string {
  return `${formatChatDay(at, now, language, clock).day} ${clock.time(at)}`
}
