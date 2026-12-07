import { describe, expect, it } from 'vitest'
import { BURST_WINDOW_MS, RUNAWAY_STARTS, recentSent, runaway, sentKey, type Sent } from '../src/background/loopGuard'

const now = 10 * 60 * 60_000

describe('loop guard', () => {
  it('lets many different starts through and holds a burst beyond the runaway limit', () => {
    const history: Sent[] = Array.from({ length: RUNAWAY_STARTS - 1 }, (_, i) => ({
      at: now - i * 1000,
      key: sentKey(`Part ${i}`),
    }))
    expect(runaway(history, [sentKey('One more')], RUNAWAY_STARTS, now, 'threads', 'This thread')).toBeNull()
    expect(runaway(history, [sentKey('A'), sentKey('B')], RUNAWAY_STARTS, now, 'threads', 'This thread')).toMatch(
      /looks like a loop/,
    )
  })

  it('forgets a burst once its window has passed', () => {
    const old: Sent[] = Array.from({ length: RUNAWAY_STARTS }, (_, i) => ({
      at: now - BURST_WINDOW_MS - 1,
      key: sentKey(`Old ${i}`),
    }))
    expect(runaway(old, [sentKey('New')], RUNAWAY_STARTS, now, 'threads', 'This thread')).toBeNull()
  })

  it('holds the same brief sent a third time within the hour, ignoring spacing and case', () => {
    const history: Sent[] = [
      { at: now - 30 * 60_000, key: sentKey('Fix the build') },
      { at: now - 20 * 60_000, key: sentKey('fix  the BUILD ') },
    ]
    expect(runaway(history, [sentKey('Fix the build')], RUNAWAY_STARTS, now, 'threads', 'This thread')).toMatch(
      /same brief/,
    )
    expect(runaway(history, [sentKey('Fix the tests')], RUNAWAY_STARTS, now, 'threads', 'This thread')).toBeNull()
  })

  it('counts a repeated message per recipient', () => {
    const history: Sent[] = [
      { at: now - 1000, key: sentKey('ping', 'a') },
      { at: now - 500, key: sentKey('ping', 'a') },
    ]
    expect(runaway(history, [sentKey('ping', 'b')], 40, now, 'messages', 'This thread')).toBeNull()
    expect(runaway(history, [sentKey('ping', 'a')], 40, now, 'messages', 'This thread')).toMatch(/same message/)
  })

  it('keeps only what can still count', () => {
    expect(
      recentSent(
        [
          { at: now - 2 * 60 * 60_000, key: 'x' },
          { at: now, key: 'y' },
        ],
        now,
      ),
    ).toEqual([{ at: now, key: 'y' }])
  })
})
