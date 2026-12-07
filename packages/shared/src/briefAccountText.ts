import type { BriefAccountItem } from './briefAccounts'

// What the brief's mail and calendar rows say, worded the same on the desktop and the phone. Each passes its own
// translate function, so this stays free of either app.

type Say = (text: string, values?: Record<string, string | number>) => string

const DAY = 86_400_000

/** Whole local days from `at` to `now`: 0 today, 1 yesterday. */
export function daysAgo(at: number, now: number): number {
  const day = (value: number) => {
    const date = new Date(value)
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  }
  return Math.max(0, Math.round((day(now) - day(at)) / DAY))
}

/** How long ago, in days, as the brief says it: today, yesterday, or a number of days. */
function ageText(at: number, now: number, say: Say): string {
  const days = daysAgo(at, now)
  return days === 0 ? say('today') : days === 1 ? say('yesterday') : say('{0} days ago', { 0: days })
}

/** Why the brief flagged a mail or meeting row, in one short line. */
export function briefAccountWhy(item: BriefAccountItem, now: number, say: Say): string {
  if (item.kind === 'meeting')
    return item.reason === 'conflict'
      ? say('Overlaps {0}', { 0: item.overlaps ?? '' })
      : item.people === 1
        ? say('1 other person, no agenda yet')
        : say('{0} people, no agenda yet', { 0: item.people })
  const age = ageText(item.at, now, say)
  switch (item.reason) {
    case 'request':
      return say('You were asked to do something {0}', { 0: age })
    case 'decision':
      return say('You were asked to decide {0}', { 0: age })
    default:
      return say('You were asked a question {0}', { 0: age })
  }
}

/** The sender's name, or their address when the message gives no name. */
export function senderName(from: string): string {
  const name = from
    .replace(/<[^>]*>/, '')
    .replace(/"/g, '')
    .trim()
  return name || from
}
