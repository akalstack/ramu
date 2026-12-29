import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LoopWindow, RunningCalls, watchResponsiveness, type LoopSample } from '../src/stallWatch'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const sample = (p50Ms: number, p99Ms: number, maxMs: number, utilization = 0.1): LoopSample => ({
  p50Ms,
  p99Ms,
  maxMs,
  utilization,
})

/** Readings handed out one per interval, as the loop would have measured them. */
const readings = (...samples: (LoopSample | null)[]) => ({ read: () => samples.shift() ?? null, stop: () => {} })

it('sums up the last readings: the median of their medians, the worst p99 and pause, and the mean busy share', () => {
  const window = new LoopWindow(3)
  expect(window.summary()).toBeNull()
  window.add(sample(1, 900, 4000, 0.9))
  window.add(sample(2, 12, 30, 0.2))
  window.add(sample(4, 15, 40, 0.3))
  // A fourth reading pushes the oldest (the slow one) out of the window.
  window.add(sample(3, 14.04, 180.26, 0.4))
  expect(window.summary()).toEqual({ p50Ms: 3, p99Ms: 15, maxMs: 180.3, utilization: 0.3 })
})

it('logs a pause long enough to notice with the calls running and the slow ones that just ended', async () => {
  const calls = new RunningCalls()
  const logged: string[] = []
  const watch = watchResponsiveness(calls, (line) => logged.push(line), {
    everyMs: 1000,
    beats: { read: () => null, stop: () => {} },
    monitor: readings(sample(1, 5, 150), null, sample(2, 240, 320), sample(3, 400, 8000)),
  })
  const done = calls.start('agent.events')
  await vi.advanceTimersByTimeAsync(1000)
  // 150 ms passes unremarked, and an interval that measured nothing changes nothing.
  await vi.advanceTimersByTimeAsync(1000)
  expect(logged).toEqual([])
  const slow = calls.start('scm.status')
  vi.setSystemTime(Date.now() + 300)
  slow()
  calls.start('fs.read')()
  await vi.advanceTimersByTimeAsync(1000)
  expect(logged).toEqual([
    'The service paused for 320 ms. Calls running: agent.events (3.3 s). Slow calls that ended: scm.status (0.3 s).',
  ])
  done()
  await vi.advanceTimersByTimeAsync(1000)
  // The long-stall line keeps its seconds, and a slow call is named only in the interval it ended in.
  expect(logged[1]).toBe(
    'The service paused for 8.0 s. Calls running: none. Slow calls that ended: agent.events (3.3 s).',
  )
  expect(watch.summary()).toEqual({ p50Ms: 2, p99Ms: 400, maxMs: 8000, utilization: 0.1 })
  watch.stop()
})

it('lists calls in progress oldest first, by how long each has run', () => {
  const calls = new RunningCalls()
  calls.start('agent.events')
  vi.setSystemTime(Date.now() + 2000)
  const done = calls.start('scm.status')
  expect(calls.list()).toEqual(['agent.events (2.0 s)', 'scm.status (0.0 s)'])
  done()
  expect(calls.list()).toEqual([expect.stringMatching(/^agent\.events/)])
})

it('names what held the service, the longest first, and counts a service that keeps pausing', async () => {
  const calls = new RunningCalls()
  const logged: string[] = []
  const watch = watchResponsiveness(calls, (line) => logged.push(line), {
    everyMs: 1000,
    beats: { read: () => null, stop: () => {} },
    monitor: readings(sample(2, 900, 1200), sample(2, 900, 1500), sample(2, 100, 150), sample(2, 900, 2000)),
  })
  calls.held('tasks.list', 40)
  calls.held('agent.events answer', 700)
  calls.held('tasks.list', 1100)
  await vi.advanceTimersByTimeAsync(1000)
  expect(logged[0]).toBe(
    'The service paused for 1200 ms. Calls running: none. Held the service: tasks.list (1100 ms), agent.events answer (700 ms).',
  )
  await vi.advanceTimersByTimeAsync(3000)
  watch.stop()
})

it('says whether the service worked through a pause or waited for the computer', async () => {
  const logged: string[] = []
  const costs = [
    { gapMs: 640, usedMs: 40.4 },
    { gapMs: 610, usedMs: 590 },
    { gapMs: 100, usedMs: 5 },
  ]
  const watch = watchResponsiveness(new RunningCalls(), (line) => logged.push(line), {
    everyMs: 1000,
    monitor: readings(sample(2, 500, 600), sample(2, 500, 600), sample(2, 500, 600)),
    beats: { read: () => costs.shift() ?? null, stop: () => {} },
  })
  await vi.advanceTimersByTimeAsync(3000)
  watch.stop()
  expect(logged).toEqual([
    'The computer kept the service waiting for 600 ms. Processor time used: 40 ms. Calls running: none.',
    'The service paused for 600 ms. Processor time used: 590 ms. Calls running: none.',
    // No beat saw this pause, so nothing is claimed about it.
    'The service paused for 600 ms. Calls running: none.',
  ])
})
