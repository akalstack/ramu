import { expect, it } from 'vitest'
import { SleepWatch } from '../src/background/sleepWatch'

it('notices a clock read that comes far later than due, and not a merely busy one', () => {
  let now = 1_000_000
  const woke: [number, number][] = []
  const watch = new SleepWatch(
    (from, to) => woke.push([from, to]),
    () => now,
  )
  watch.tick()
  now += 30_000
  watch.tick()
  // A busy host reads its clock a minute late: not asleep.
  now += 90_000
  watch.tick()
  expect(woke).toEqual([])
  // The Mac slept for seven hours.
  const slept = now
  now += 7 * 60 * 60_000
  watch.tick()
  expect(woke).toEqual([[slept, now]])
  now += 30_000
  watch.tick()
  expect(woke).toHaveLength(1)
})
