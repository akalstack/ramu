import { afterEach, expect, it, vi } from 'vitest'
import type { HostPressure } from '@ramu/shared/resources'
import { AdmissionQueue } from '../src/background/admission'

const queues: AdmissionQueue[] = []
afterEach(() => {
  for (const queue of queues.splice(0)) queue.stop()
})

function host(options: { pressure?: HostPressure | null; running?: number; limit?: number } = {}) {
  const state = {
    pressure: options.pressure ?? null,
    running: options.running ?? 0,
    limit: options.limit ?? 4,
    clock: 0,
  }
  const changed = vi.fn()
  const queue = new AdmissionQueue(
    { pressure: () => state.pressure, running: () => state.running, limit: () => state.limit },
    changed,
    () => state.clock,
  )
  queues.push(queue)
  return { state, queue, changed }
}

const low = { memory: true, cpu: false }

it('lets starts through at once while the host has room', () => {
  const { queue } = host()
  expect(queue.enter('a', () => {})).toBe(true)
  expect(queue.queued()).toEqual([])
})

it('holds starts in order under pressure and starts them in that order once it clears', () => {
  const { state, queue, changed } = host({ pressure: low, limit: 1 })
  const started: string[] = []
  const start = (taskId: string) => {
    const go = () => {
      if (queue.enter(taskId, go)) {
        started.push(taskId)
        state.running++
      }
    }
    go()
  }
  start('routine')
  start('split-part')
  expect(started).toEqual([])
  expect(queue.queued()).toEqual(['routine', 'split-part'])
  expect(queue.waiting('routine')).toBe(true)
  expect(changed).toHaveBeenCalled()
  // Pressure clears: only as many as may run start, first in line first.
  state.pressure = null
  queue.pump()
  expect(started).toEqual(['routine'])
  expect(queue.queued()).toEqual(['split-part'])
  // Its agent starting counts until the running count shows it, so the next waits even before it does.
  state.running--
  queue.pump()
  expect(started).toEqual(['routine'])
  // The first one's turn ends a while later, which makes room for the next.
  state.clock += 60_000
  queue.pump()
  expect(started).toEqual(['routine', 'split-part'])
  expect(queue.queued()).toEqual([])
})

it('keeps newcomers behind the line even when room appears between checks', () => {
  const { state, queue } = host({ pressure: { memory: false, cpu: true } })
  expect(queue.enter('first', () => {})).toBe(false)
  state.pressure = null
  // A new start does not jump ahead of the one already waiting.
  expect(queue.enter('second', () => {})).toBe(false)
  expect(queue.queued()).toEqual(['first', 'second'])
})

it('waits while the host already runs as many agents as it may', () => {
  const { state, queue } = host({ running: 2, limit: 2 })
  expect(queue.enter('a', () => {})).toBe(false)
  state.running = 1
  queue.pump()
  expect(queue.enter('a', () => {})).toBe(true)
})

it('lets Start now through ahead of the line and past the pressure', () => {
  const { queue } = host({ pressure: low })
  const woken = vi.fn()
  queue.enter('a', () => {})
  queue.enter('b', woken)
  expect(queue.startNow('b')).toBe(true)
  expect(woken).toHaveBeenCalledTimes(1)
  expect(queue.enter('b', () => {})).toBe(true)
  expect(queue.queued()).toEqual(['a'])
  expect(queue.startNow('not-waiting')).toBe(false)
})

it('drops starts that are no longer wanted', () => {
  const { state, queue } = host({ pressure: low })
  let wanted = true
  queue.enter(
    'goal',
    () => {},
    () => wanted,
  )
  wanted = false
  state.pressure = null
  queue.pump()
  expect(queue.queued()).toEqual([])
  expect(queue.waiting('goal')).toBe(false)
})

it('resolves a wait once there is room, and gives up its place when cancelled', async () => {
  const { state, queue } = host({ pressure: low })
  const abort = new AbortController()
  const cancelled = queue.wait('a', abort.signal)
  const waiting = queue.wait('b')
  abort.abort()
  await expect(cancelled).rejects.toThrow(/Stopped waiting/)
  expect(queue.queued()).toEqual(['b'])
  state.pressure = null
  queue.pump()
  await expect(waiting).resolves.toBeUndefined()
})

it('stops saying a start waits once it is no longer wanted, and Start now on it starts nothing', () => {
  const { queue } = host({ pressure: low })
  let wanted = true
  const woken = vi.fn()
  queue.enter('thread', woken, () => wanted)
  expect(queue.waiting('thread')).toBe(true)
  // The thread got its agent another way (the person sent it a message): its card no longer waits for room.
  wanted = false
  expect(queue.waiting('thread')).toBe(false)
  // Start now pressed on a card read before that, or twice, never wakes a second start.
  expect(queue.startNow('thread')).toBe(false)
  expect(queue.startNow('thread')).toBe(false)
  expect(woken).not.toHaveBeenCalled()
  expect(queue.queued()).toEqual([])
})
