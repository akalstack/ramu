import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ServiceWatch } from '../src/main/serviceWatch'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function watch(options: { fails?: number; stoppedOnPurpose?: () => boolean } = {}) {
  const starts: number[] = []
  let failures = options.fails ?? 0
  const service = new ServiceWatch({
    start: async () => {
      starts.push(Date.now())
      if (failures-- > 0) throw new Error('could not start')
    },
    stoppedOnPurpose: options.stoppedOnPurpose ?? (() => false),
    baseDelayMs: 1000,
    maxDelayMs: 8000,
    stableMs: 60_000,
  })
  return { service, starts }
}

it('starts the service again soon after it stops', async () => {
  const { service, starts } = watch()
  service.observe(true)
  service.observe(false)
  await vi.advanceTimersByTimeAsync(999)
  expect(starts).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(1)
  expect(starts).toHaveLength(1)
})

it('waits longer after each start that does not hold, up to a limit', async () => {
  const { service, starts } = watch({ fails: 10 })
  service.observe(false)
  await vi.advanceTimersByTimeAsync(60_000)
  const gaps = starts.slice(1).map((at, index) => at - starts[index]!)
  expect(gaps.slice(0, 4)).toEqual([2000, 4000, 8000, 8000])
})

it('forgets earlier failures once a connection holds', async () => {
  const { service, starts } = watch({ fails: 3 })
  service.observe(false)
  await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000)
  expect(starts).toHaveLength(4)
  service.observe(true)
  await vi.advanceTimersByTimeAsync(60_000)
  service.observe(false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(starts).toHaveLength(5)
})

it('leaves a service the person stopped alone', async () => {
  const { service, starts } = watch({ stoppedOnPurpose: () => true })
  service.observe(false)
  await vi.advanceTimersByTimeAsync(120_000)
  expect(starts).toHaveLength(0)
})

it('waits while held by a restart or a quit, and resumes when released', async () => {
  const { service, starts } = watch()
  const release = service.hold()
  service.observe(false)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(starts).toHaveLength(0)
  release()
  release()
  await vi.advanceTimersByTimeAsync(1000)
  expect(starts).toHaveLength(1)
})

it('does nothing once the service is back before the wait ends', async () => {
  const { service, starts } = watch()
  service.observe(false)
  service.observe(true)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(starts).toHaveLength(0)
})

it('stops for good when closed', async () => {
  const { service, starts } = watch()
  service.close()
  service.observe(false)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(starts).toHaveLength(0)
})
