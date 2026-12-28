import { translate, type Language } from '../i18n'
import { formatChatDate, formatChatDay, needsChatDate, sameDay } from './chatDates'
import { deviceClock, type Clock } from './deviceClock'

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
/** Up to this old a time says how long ago it was; older ones give the day and the time. */
const RELATIVE_FOR = 12 * HOUR
/** How far a host's clock may run ahead of this device's and still read as now. */
const AHEAD = MINUTE

/** Whether a time still says how long ago it was, so it is not yet the day and the clock time. */
export const isRelativeTime = (at: number, now: number) => now - at < RELATIVE_FOR && at - now <= AHEAD

/** How long until the words for `at` change; null once they are a day and a time, which stay. */
export function messageTimeChangesIn(at: number, now: number): number | null {
  if (!isRelativeTime(at, now)) return null
  const age = now - at
  if (age < 0) return 10 * SECOND - age
  const step = age < MINUTE ? 10 * SECOND : age < HOUR ? MINUTE : HOUR
  return step - (age % step)
}

/**
 * When a message was sent, the one wording both apps use: just now, 20s ago, 5m ago, 3h ago, then "Today 06:10",
 * "Yesterday 18:45", "14 Dec, 18:45", and with the year when it is another one. Seconds go in tens, so it does not flicker.
 */
export function messageTime(at: number, now: number, language: Language, clock: Clock = deviceClock(language)): string {
  if (isRelativeTime(at, now)) {
    const age = Math.max(0, now - at)
    if (age < 10 * SECOND) return translate(language, 'just now')
    if (age < MINUTE) return translate(language, '{count}s ago', { count: Math.floor(age / (10 * SECOND)) * 10 })
    if (age < HOUR) return translate(language, '{count}m ago', { count: Math.floor(age / MINUTE) })
    return translate(language, '{count}h ago', { count: Math.floor(age / HOUR) })
  }
  const { day, named } = formatChatDay(at, now, language, clock)
  return `${day}${named ? '' : ','} ${clock.time(at)}`
}

/**
 * The label above a message that shows its own time: the day where a new one begins, and after a long pause the time,
 * until the message under it says the same.
 */
export function messageGroupLabel(
  at: number | undefined,
  previousAt: number | undefined,
  now: number,
  language: Language,
  clock: Clock = deviceClock(language),
): string | undefined {
  if (at === undefined || !needsChatDate(at, previousAt)) return undefined
  if (previousAt === undefined || !Number.isFinite(previousAt) || !sameDay(new Date(at), new Date(previousAt)))
    return formatChatDay(at, now, language, clock).day
  return isRelativeTime(at, now) ? formatChatDate(at, now, language, clock) : undefined
}

export interface MessageClock {
  /** Calls `redraw` whenever the words for `at` may have changed, until the returned function is called. */
  watch(at: number, redraw: () => void): () => void
  /** Whether the app can be seen. Hidden, nothing runs; seen again, every time is read anew at once. */
  show(visible: boolean): void
}

/**
 * The one timer behind every message time on screen. It sleeps until the soonest change among them, so it runs every
 * ten seconds while a message is fresh, then by the minute, then by the hour, and not at all once each gives its date.
 */
export function createMessageClock(now: () => number = Date.now): MessageClock {
  const watched = new Set<{ at: number; redraw: () => void }>()
  let visible = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const plan = () => {
    clearTimeout(timer)
    timer = undefined
    if (!visible) return
    const time = now()
    let next = Infinity
    for (const { at } of watched) next = Math.min(next, messageTimeChangesIn(at, time) ?? Infinity)
    // Never twice in one second: times a moment apart change together.
    if (next < Infinity) timer = setTimeout(tick, Math.max(SECOND, next))
  }
  const tick = () => {
    for (const { redraw } of [...watched]) redraw()
    plan()
  }
  return {
    watch(at, redraw) {
      const entry = { at, redraw }
      watched.add(entry)
      plan()
      return () => {
        watched.delete(entry)
        plan()
      }
    },
    show(next) {
      if (visible === next) return
      visible = next
      if (visible) tick()
      else plan()
    },
  }
}
