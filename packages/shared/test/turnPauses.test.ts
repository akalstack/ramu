import { expect, it } from 'vitest'
import { pausedSince, pausedWithin, waitedLine, workClock, workedFor, type TurnPause } from '../src/chat/turnPauses'

const pause = (from: number, to?: number, why: TurnPause['why'] = 'person'): TurnPause => ({
  kind: 'turn-pause',
  why,
  from,
  ...(to === undefined ? {} : { to }),
})

it('counts overlapping waits once and only their part inside the turn', () => {
  expect(pausedWithin([pause(10, 30), pause(20, 40, 'room')], 0, 100)).toEqual({ ms: 30, person: 20, other: 10 })
  expect(pausedWithin([pause(0, 30), pause(90)], 20, 100)).toEqual({ ms: 20, person: 20, other: 0 })
  expect(pausedWithin([], 0, 100).ms).toBe(0)
})

it('stands still while a wait is open and counts on from there after it', () => {
  const waiting = workClock(1000, pausedSince([pause(2000, 3000), pause(5000)], 1000))
  expect([workedFor(waiting, 9000), workedFor(waiting, 99_000)]).toEqual([3000, 3000])
  const answered = workClock(1000, pausedSince([pause(2000, 3000), pause(5000, 9000)], 1000))
  expect(workedFor(answered, 9000)).toBe(3000)
  expect(workedFor(answered, 10_000)).toBe(4000)
})

it('keeps a turn without recorded waits as it was', () => {
  expect(pausedSince([], 1000)).toBeNull()
  expect(workedFor(workClock(1000, undefined), 4000)).toBe(3000)
})

it('tells a wait only when it was longer than a minute', () => {
  const say = (text: string, values?: Record<string, string>) => text.replace('{0}', values?.[0] ?? '')
  const format = (ms: number) => `${ms / 1000}s`
  expect(waitedLine({ person: 60_000, other: 0 }, say, format)).toBeNull()
  expect(waitedLine({ person: 90_000, other: 120_000 }, say, format)).toBe('Waited for you 90s · Paused for 120s')
})
