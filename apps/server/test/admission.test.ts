import { afterEach, expect, it, vi } from 'vitest'
import type { HostPressure } from '@ramu/shared/resources'
import { AdmissionQueue, agentsAtWork, LOADED_SPACING_MS, PROCESSOR_WAIT_MS } from '../src/background/admission'

const queues: AdmissionQueue[] = []
afterEach(() => {
  for (const queue of queues.splice(0)) queue.stop()
})

function host(
  options: { pressure?: HostPressure | null; running?: number; limit?: number; loadPerCore?: number } = {},
) {
  const state = {
    pressure: options.pressure ?? null,
    running: options.running ?? 0,
    limit: options.limit ?? 4,
    loadPerCore: options.loadPerCore ?? 0.5,
    clock: 0,
  }
  const changed = vi.fn()
  const queue = new AdmissionQueue(
    {
      pressure: () => state.pressure,
      running: () => state.running,
      limit: () => state.limit,
      loadPerCore: () => state.loadPerCore,
    },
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

it('says why a start waits and where it is in line', () => {
  const { state, queue } = host({ running: 4, limit: 4 })
  queue.enter('a', () => {})
  queue.enter('b', () => {})
  expect(queue.waitOf('b')).toEqual({ position: 2, why: 'agents', running: 4, limit: 4 })
  // Room on the count, but the processor stays saturated: that is the reason now.
  state.running = 1
  state.pressure = { memory: false, cpu: true }
  expect(queue.waitOf('a')).toMatchObject({ position: 1, why: 'processor' })
  state.pressure = low
  expect(queue.waitOf('a')).toMatchObject({ why: 'memory' })
  expect(queue.waitOf('not-waiting')).toBeNull()
})

it('never counts Ramu’s chat, helpers or resting agents against the limit', () => {
  const chat = (taskId: string) => taskId === 'ramu'
  const sessions = [
    { taskId: 'ramu', parentId: null, state: 'running' },
    { taskId: 'a', parentId: null, state: 'running' },
    { taskId: 'a', parentId: 'main-a', state: 'running' },
    { taskId: 'b', parentId: null, state: 'starting' },
    { taskId: 'c', parentId: null, state: 'idle' },
    // Waiting on the person holds no slot either.
    { taskId: 'd', parentId: null, state: 'needs-input' },
  ] as const
  expect(agentsAtWork(sessions, chat)).toBe(2)
  // The chat at work plus three threads on a host that allows four: a fourth thread still has room.
  const busy = ['ramu', 'a', 'b', 'c'].map((taskId) => ({ taskId, parentId: null, state: 'running' }) as const)
  const queue = new AdmissionQueue({ pressure: () => null, running: () => agentsAtWork(busy, chat), limit: () => 4 })
  queues.push(queue)
  expect(queue.enter('d', () => {})).toBe(true)
})

it('puts starts the person asked for ahead of unattended ones, first come first served within each', () => {
  const { state, queue } = host({ pressure: low, limit: 4 })
  queue.enter('routine', () => {})
  queue.enter('asked-1', () => {}, undefined, 'requested')
  queue.enter('goal', () => {})
  queue.enter('asked-2', () => {}, undefined, 'requested')
  expect(queue.queued()).toEqual(['asked-1', 'asked-2', 'routine', 'goal'])
  // Only low memory holds a requested start, and it says so.
  expect(queue.waitOf('asked-2')).toMatchObject({ position: 2, why: 'memory' })
  state.pressure = null
  state.running = 4
  queue.pump()
  // Memory is back: both requested starts go although four agents run; the routine and the goal still wait.
  expect(queue.queued()).toEqual(['routine', 'goal'])
})

it('lets a requested start through a full host and a busy processor, but not low memory', () => {
  const { state, queue } = host({ pressure: { memory: false, cpu: true }, running: 4, limit: 4 })
  expect(queue.enter('routine', () => {})).toBe(false)
  // It passes the routine waiting ahead of it.
  expect(queue.enter('asked', () => {}, undefined, 'requested')).toBe(true)
  state.pressure = low
  expect(queue.enter('asked-later', () => {}, undefined, 'requested')).toBe(false)
  expect(queue.waitOf('asked-later')).toMatchObject({ position: 1, why: 'memory' })
})

it('lets a start held only by a busy processor go after twenty minutes, never one held by memory or a full host', () => {
  const { state, queue } = host({ pressure: { memory: false, cpu: true }, running: 1, limit: 4 })
  const woken: string[] = []
  queue.enter('routine', (how) => woken.push(how))
  state.clock += PROCESSOR_WAIT_MS - 1
  queue.pump()
  expect(woken).toEqual([])
  state.clock += 1
  queue.pump()
  expect(woken).toEqual(['room'])
  // Memory pressure or a full count still hold, however long it waited.
  queue.enter('memory', () => woken.push('memory'))
  queue.enter('full', () => woken.push('full'))
  state.pressure = low
  state.clock += PROCESSOR_WAIT_MS
  queue.pump()
  state.pressure = { memory: false, cpu: true }
  state.running = 4
  queue.pump()
  expect(woken).toEqual(['room'])
})

it('tells a woken start whether the line gave it room or the person chose Start now', () => {
  const { state, queue } = host({ pressure: low })
  const how: string[] = []
  queue.enter('a', (admitted) => how.push(`a:${admitted}`))
  queue.enter('b', (admitted) => how.push(`b:${admitted}`))
  queue.startNow('b')
  state.pressure = null
  queue.pump()
  expect(how).toEqual(['b:start-now', 'a:room'])
})

it('moves a waiting start up or to the front of its class, keeping requested starts ahead, and puts one back by its order', () => {
  const { queue, changed } = host({ pressure: low })
  for (const taskId of ['a', 'b', 'c', 'd']) queue.enter(taskId, () => {})
  queue.enter('asked', () => {}, undefined, 'requested')
  expect(queue.queued()).toEqual(['asked', 'a', 'b', 'c', 'd'])
  changed.mockClear()
  // Up passes only the one ahead of it.
  const up = queue.move('d', 'up')
  expect(up).not.toBeNull()
  expect(queue.queued()).toEqual(['asked', 'a', 'b', 'd', 'c'])
  expect(queue.waitOf('d')?.position).toBe(4)
  expect(changed).toHaveBeenCalled()
  // To the front of the unattended starts; the person's own request still goes first.
  const front = queue.move('c', 'front')!
  expect(queue.queued()).toEqual(['asked', 'c', 'a', 'b', 'd'])
  // Already first, or not waiting: nothing moves.
  expect(queue.move('c', 'up')).toBeNull()
  expect(queue.move('asked', 'front')).toBeNull()
  expect(queue.move('gone', 'up')).toBeNull()
  // Leaving and joining again with its kept order (a restart, or Undo after Cancel) puts it back in the same place.
  queue.leave('c')
  expect(queue.queued()).toEqual(['asked', 'a', 'b', 'd'])
  queue.enter('c', () => {}, undefined, 'unattended', front)
  expect(queue.queued()).toEqual(['asked', 'c', 'a', 'b', 'd'])
})

it('releases a loaded host’s line one start at a time, spaced, even once a busy processor’s wait is over', () => {
  const { state, queue } = host({ pressure: { memory: false, cpu: true }, loadPerCore: 4.5, limit: 12 })
  const started: string[] = []
  for (const taskId of ['a', 'b', 'c']) {
    const go = () => {
      if (queue.enter(taskId, go)) started.push(taskId)
    }
    go()
  }
  expect(started).toEqual([])
  state.clock = PROCESSOR_WAIT_MS
  queue.pump()
  expect(started).toEqual(['a'])
  state.clock += LOADED_SPACING_MS / 2
  queue.pump()
  expect(started).toEqual(['a'])
  expect(queue.waitOf('b')).toMatchObject({ position: 1, why: 'processor' })
  state.clock += LOADED_SPACING_MS / 2
  queue.pump()
  expect(started).toEqual(['a', 'b'])
})

it('spaces starts the person asked for while the load is above the cores, and lets them all through once it is not', () => {
  const { state, queue } = host({ loadPerCore: 2 })
  expect(queue.enter('first', () => {}, undefined, 'requested')).toBe(true)
  expect(queue.enter('second', () => {}, undefined, 'requested')).toBe(false)
  state.loadPerCore = 0.8
  queue.pump()
  expect(queue.queued()).toEqual([])
  expect(queue.enter('third', () => {}, undefined, 'requested')).toBe(true)
})

it('says how many more agents could start here after the line, and none under pressure', () => {
  const { queue, state } = host({ running: 1, limit: 4 })
  expect(queue.spare()).toBe(3)
  state.pressure = { memory: true, cpu: false }
  queue.enter(
    'waiting',
    () => {},
    () => true,
    'unattended',
  )
  expect(queue.spare()).toBe(0)
  state.pressure = null
  state.running = 3
  expect(queue.spare()).toBe(0)
})

it('holds unattended starts while the disk is nearly full, but lets requested ones through', () => {
  const { queue, state } = host({ pressure: { memory: false, cpu: false, disk: true } })
  expect(queue.enter('routine', () => {}, undefined, 'unattended')).toBe(false)
  expect(queue.waitOf('routine')?.why).toBe('disk')
  expect(queue.enter('asked', () => {}, undefined, 'requested')).toBe(true)
  expect(queue.spare()).toBe(0)
  expect(queue.heavyLoad()).toBe(true)
  state.pressure = null
  queue.pump()
  expect(queue.queued()).toEqual([])
})

it('asks idle work to give memory back when a start has to wait for it, and not when it waits for anything else', () => {
  const makeRoom = vi.fn()
  const state = { pressure: low as HostPressure | null }
  const queue = new AdmissionQueue({
    pressure: () => state.pressure,
    running: () => 4,
    limit: () => 4,
    makeRoom,
  })
  queues.push(queue)
  expect(queue.enter('a', () => {}, undefined, 'requested')).toBe(false)
  expect(makeRoom).toHaveBeenCalledOnce()
  state.pressure = null
  // Waiting for an agent slot frees nothing: those agents are working.
  expect(queue.enter('b', () => {})).toBe(false)
  expect(makeRoom).toHaveBeenCalledOnce()
})
