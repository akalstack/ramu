import { translate, type Language } from '../i18n'
import { limitResetText } from '../providers/loginUsage'
import { planName } from '../providers/providers'
import type { UsageReading } from '../types'
import { hostLine, loginsWithRoom, type LoginRow } from '../usageAcrossHosts'
import { groupReadingsByPlan, usageLeftPercent, usagePace, usageTone, usageWindow } from './presentation'

// What the Plan limits list says, the same on the desktop and the phone.

/** One column of a provider's list: a limit window, of the whole plan or of one model group. */
const columnKey = (reading: Pick<UsageReading, 'window' | 'scope'>) =>
  `${reading.window}\0${reading.scope?.trim() ?? ''}`

/** The columns a provider's logins share, so one window stands in the same place in every row. */
export function planColumns(rows: readonly Pick<LoginRow, 'readings'>[]): string[] {
  return groupReadingsByPlan(rows.flatMap((row) => row.readings)).flatMap((group) => [
    ...new Set(group.readings.map(columnKey)),
  ])
}

/** A login's reading for each of `columns`, or null where it has no such window and its place stays empty. */
export const planCells = (readings: readonly UsageReading[], columns: readonly string[]): (UsageReading | null)[] =>
  columns.map((column) => readings.find((reading) => columnKey(reading) === column) ?? null)

const SOON_MS = 24 * 60 * 60_000
/** Before this share of a window has passed, a burst at its start says little about the rest. */
const PACE_SAYS = 0.1

export interface PlanWindow {
  /** What is left, in whole percent; null when the provider reported none. */
  left: number | null
  /** `warn` close to the limit or on course to reach it, `bad` at it; a normal reading keeps the text's colour. */
  tone: 'ok' | 'warn' | 'bad'
  /** Where an even use of the window would stand now on the bar, in percent left; null when it cannot be told. */
  mark: number | null
  /** The mark in words, for a hover; null without one. */
  markText: string | null
  name: string
  /** What stands in for a percentage nobody reported; null as well when the note already says the limit is reached. */
  missing: string | null
  /** The line under the bar. */
  note: string
  /** Whether the note itself is what to look at. */
  noteTone: 'quiet' | 'warn' | 'bad'
  /** All of it as one sentence for a screen reader. */
  label: string
}

/** "2h 56m", "45m": how long until a limit is back. */
function untilText(ms: number, language: Language): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return translate(language, '{0}m', { 0: minutes })
  if (minutes % 60 === 0) return translate(language, '{0}h', { 0: minutes / 60 })
  return translate(language, '{0}h {1}m', { 0: Math.floor(minutes / 60), 1: minutes % 60 }).replace(/ /g, '\u00a0')
}

export function planWindow(reading: UsageReading, language: Language, now = Date.now()): PlanWindow {
  const say = (text: string, values?: Record<string, string | number>) => translate(language, text, values)
  const reached = reading.status === 'limited' || usageLeftPercent(reading) === 0
  // A notice proves the limit, and its percentage is only made up from that.
  const left = reading.source === 'notice' ? null : usageLeftPercent(reading)
  const close = !reached && left !== null && usageTone(reading) !== 'ok'
  const pace = usagePace(reading, now)
  const early = !reached && pace?.state === 'ahead' && pace.elapsed >= PACE_SAYS
  const when = limitResetText(reading, language, now)?.replace(/\s/g, '\u00a0')
  const passed = !!reading.resetsAt && reading.resetsAt <= now
  // The window first: cut short in a narrow place, two limits of one model group still read apart.
  const scope = reading.scope?.trim()
  const window = usageWindow({ ...reading, scope: undefined }, false, language)
  const name = scope ? `${window} · ${scope}` : window
  const missing =
    left !== null || (reached && !passed)
      ? null
      : say(reading.source === 'notice' ? 'Limit reported, usage unavailable' : 'Not reported')
  const note = passed
    ? say('Reset time passed, waiting for an update')
    : reached
      ? !when
        ? say('Limit reached')
        : reading.resetsAt! - now < SOON_MS
          ? say('Limit reached · back in {0}', { 0: untilText(reading.resetsAt! - now, language) })
          : say('Limit reached · back {0}', { 0: when })
      : early && when
        ? say('May run out before {0}', { 0: when })
        : close
          ? when
            ? say('Nearly out · resets {0}', { 0: when })
            : say('Nearly out')
          : when
            ? say('resets {0}', { 0: when })
            : say('No reset time reported')
  const noteTone = passed ? 'quiet' : reached ? 'bad' : early || close ? 'warn' : 'quiet'
  const passedText = pace && say('{0}% of the window passed', { 0: pace.elapsedPercent })
  return {
    left,
    mark: pace && left !== null ? pace.expectedLeftPercent : null,
    markText:
      pace && left !== null ? say('{0}% of the window passed, {1}% left', { 0: pace.elapsedPercent, 1: left }) : null,
    tone: reached ? 'bad' : close ? 'warn' : 'ok',
    name,
    missing,
    note,
    noteTone,
    label: `${name}: ${[missing ?? (left === null ? null : say('{0}% left', { 0: left })), passedText, note].filter(Boolean).join(', ')}`,
  }
}

/** Beside a login's name: that threads use it, or that it is the one the list was opened for; null for the others. */
export const loginMark = (row: { inUse: boolean; chosen: boolean }): 'In use' | 'Selected' | null =>
  row.inUse ? 'In use' : row.chosen ? 'Selected' : null

/** "5 logins · 3 with room", leaving the room out while every login has it. Nothing for a single login. */
export function loginCount(rows: readonly Pick<LoginRow, 'readings'>[], language: Language): string | null {
  if (rows.length < 2) return null
  const room = loginsWithRoom(rows)
  return room === rows.length
    ? translate(language, '{0} logins', { 0: rows.length })
    : translate(language, '{0} logins · {1} with room', { 0: rows.length, 1: room })
}

/**
 * The quiet line under a login's name: its plan and where it is signed in, such as "Pro · this computer, Studio", or
 * the first place and "+2" for a longer list, whose names are all in `all`. `own` is this computer, which goes by those
 * words; `hosts` is off while only one host is connected. Null when there is nothing to say.
 */
export function loginLine(
  row: Pick<LoginRow, 'plan' | 'where'>,
  { own, hosts, language }: { own: string | null; hosts: boolean; language: Language },
): { text: string; all: string; more: number } | null {
  const name = (place: LoginRow['where'][number]) =>
    place.hostId === own ? translate(language, 'this computer') : place.host
  const { shown, hidden } = hostLine(hosts ? row.where : [], own ?? undefined)
  const line = (places: string) => {
    const words = [row.plan && planName(row.plan), places].filter(Boolean).join(' · ')
    return words.charAt(0).toUpperCase() + words.slice(1)
  }
  if (!row.plan && !shown.length) return null
  return {
    text: line(shown.map(name).join(', ') + (hidden.length ? ` +${hidden.length}` : '')),
    all: line([...shown, ...hidden].map(name).join(', ')),
    more: hidden.length,
  }
}
