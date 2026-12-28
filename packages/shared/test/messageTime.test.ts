import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clockFor } from '../src/chat/deviceClock'
import { createMessageClock, messageGroupLabel, messageTime, messageTimeChangesIn } from '../src/chat/messageTime'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const en24 = clockFor('en-GB', false)
const en12 = clockFor('en-US', true)
const id24 = clockFor('id-ID', false)
const now = new Date(2026, 11, 27, 18, 45).getTime()
const ago = (ms: number) => messageTime(now - ms, now, 'en', en24)

describe('when a message was sent', () => {
  it('says how long ago at each boundary', () => {
    expect(ago(0)).toBe('just now')
    expect(ago(10 * SECOND - 1)).toBe('just now')
    expect(ago(10 * SECOND)).toBe('10s ago')
    expect(ago(29 * SECOND)).toBe('20s ago')
    expect(ago(MINUTE - 1)).toBe('50s ago')
    expect(ago(MINUTE)).toBe('1m ago')
    expect(ago(HOUR - 1)).toBe('59m ago')
    expect(ago(HOUR)).toBe('1h ago')
    expect(ago(12 * HOUR - 1)).toBe('11h ago')
    expect(ago(12 * HOUR)).toBe('Today 06:45')
  })
  it('gives the day and time after that, across midnight and a new year', () => {
    expect(messageTime(new Date(2026, 11, 26, 18, 45).getTime(), now, 'en', en24)).toBe('Yesterday 18:45')
    expect(messageTime(new Date(2026, 11, 14, 18, 45).getTime(), now, 'en', en24)).toBe('14 Dec, 18:45')
    // A few minutes past midnight still reads as minutes, not as yesterday.
    const midnight = new Date(2026, 11, 28, 0, 2).getTime()
    expect(messageTime(new Date(2026, 11, 27, 23, 58).getTime(), midnight, 'en', en24)).toBe('4m ago')
    const newYear = new Date(2027, 0, 1, 14).getTime()
    expect(messageTime(new Date(2026, 11, 31, 23, 0).getTime(), newYear, 'en', en24)).toBe('Yesterday 23:00')
    expect(messageTime(new Date(2026, 11, 30, 23, 0).getTime(), newYear, 'en', en24)).toBe('30 Dec 2026, 23:00')
  })
  it('follows the language and the 12 or 24 hour clock', () => {
    const early = new Date(2026, 11, 27, 6, 10).getTime()
    expect(messageTime(early, now, 'en', en12).replace(/\s/g, ' ')).toBe('Today 6:10 AM')
    expect(messageTime(early, now, 'id', id24)).toBe('Hari ini 06.10')
    expect(messageTime(now - 20 * SECOND, now, 'id', id24)).toBe('20 dtk lalu')
    expect(id24.full(early)).toMatch(/27 Desember 2026/)
  })
  it('reads as now when the host’s clock is slightly ahead, and as its date when it is far off', () => {
    expect(ago(-20 * SECOND)).toBe('just now')
    expect(ago(-HOUR)).toBe('Today 19:45')
  })
  it('knows when its words change next', () => {
    expect(messageTimeChangesIn(now - 12 * SECOND, now)).toBe(8 * SECOND)
    expect(messageTimeChangesIn(now - 90 * SECOND, now)).toBe(30 * SECOND)
    expect(messageTimeChangesIn(now - 90 * MINUTE, now)).toBe(30 * MINUTE)
    expect(messageTimeChangesIn(now - 12 * HOUR, now)).toBeNull()
    expect(messageTimeChangesIn(now + 5 * SECOND, now)).toBe(15 * SECOND)
  })
})

describe('the label above a message', () => {
  const label = (at: number, previous?: number) => messageGroupLabel(at, previous, now, 'en', en24)
  it('names the day where a new one begins', () => {
    expect(label(now)).toBe('Today')
    expect(label(now, now - 24 * HOUR)).toBe('Today')
    expect(label(new Date(2026, 11, 14, 9).getTime())).toBe('14 Dec')
  })
  it('gives the time after a long pause, until the message says the same', () => {
    expect(label(now - HOUR, now - 2 * HOUR)).toBe('Today 17:45')
    expect(label(now - 13 * HOUR, now - 14 * HOUR)).toBeUndefined()
    expect(label(now, now - MINUTE)).toBeUndefined()
  })
})

describe('the timer behind the times', () => {
  beforeEach(() => void vi.useFakeTimers({ now }))
  afterEach(() => void vi.useRealTimers())

  it('is one timer that slows from ten seconds to a minute to an hour, then stops', () => {
    const clock = createMessageClock()
    const redraw = vi.fn()
    clock.watch(now, redraw)
    clock.watch(now, () => {})
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(MINUTE)
    expect(redraw).toHaveBeenCalledTimes(6)
    vi.advanceTimersByTime(59 * MINUTE)
    expect(redraw).toHaveBeenCalledTimes(6 + 59)
    vi.advanceTimersByTime(11 * HOUR)
    expect(redraw).toHaveBeenCalledTimes(6 + 59 + 11)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('runs only for what is watched', () => {
    const clock = createMessageClock()
    clock.watch(now - 24 * HOUR, () => {})
    expect(vi.getTimerCount()).toBe(0)
    const stop = clock.watch(now, () => {})
    expect(vi.getTimerCount()).toBe(1)
    stop()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('stops while the app is hidden and sets every time again when it is back', () => {
    const clock = createMessageClock()
    const redraw = vi.fn()
    clock.watch(now, redraw)
    clock.show(false)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(HOUR)
    expect(redraw).not.toHaveBeenCalled()
    clock.show(true)
    expect(redraw).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)
  })
})
