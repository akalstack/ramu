import { afterEach, expect, it, vi } from 'vitest'
import type { HostPressure } from '@ramu/shared/resources'
import {
  AdmissionQueue,
  agentsAtWork,
  LOADED_SPACING_MS,
  OVERTAKEN_MS,
  PROCESSOR_WAIT_MS,
  threadsAtWork,
} from '../src/background/admission'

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
    working: [] as string[],
  }
  const changed = vi.fn()
  const queue = new AdmissionQueue(
    {
      pressure: () => state.pressure,
      running: () => state.running,
      limit: () => state.limit,
      loadPerCore: () => state.loadPerCore,
      working: () => state.working,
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

it('remembers when the person pressed Start now, only for starts it let through', () => {
  const { state, queue } = host({ pressure: low })
  queue.enter('a', () => {})
  state.clock = 500
  queue.startNow('a')
  queue.startNow('not-waiting')
  expect(queue.startNowTimes()).toEqual([500])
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
  expect(queue.waitOf('b')).toEqual({ position: 2, why: 'agents', running: 4, limit: 4, since: 0 })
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

it('puts threads an agent started for the person ahead of unattended ones, first come first served within each', () => {
  const { state, queue } = host({ pressure: low, limit: 4 })
  queue.enter('routine', () => {})
  queue.enter('asked-1', () => {}, undefined, 'delegated')
  queue.enter('goal', () => {})
  queue.enter('asked-2', () => {}, undefined, 'delegated')
  expect(queue.queued()).toEqual(['asked-1', 'asked-2', 'routine', 'goal'])
  expect(queue.waitOf('asked-2')).toMatchObject({ position: 2, why: 'memory' })
  // Memory is back with room for two: the delegated threads take it, in order, and the rest still wait.
  state.pressure = null
  state.running = 2
  queue.pump()
  expect(queue.queued()).toEqual(['routine', 'goal'])
})

it('holds a delegated start at the agent limit and starts a chat’s batch in the order it was asked for', () => {
  // One message leads an agent to start five threads on a host that allows three and already runs one.
  const { state, queue } = host({ running: 1, limit: 3 })
  const started: string[] = []
  const batch = ['one', 'two', 'three', 'four', 'five']
  for (const taskId of batch) {
    const go = () => {
      if (queue.enter(taskId, go, undefined, 'delegated')) started.push(taskId)
    }
    go()
  }
  expect(started).toEqual(['one', 'two'])
  expect(queue.queued()).toEqual(['three', 'four', 'five'])
  expect(queue.waitOf('four')).toEqual({ position: 2, why: 'agents', running: 3, limit: 3, since: 0 })
  // Still full: nothing more starts, however often the line is checked.
  state.running = 3
  state.clock += 60_000
  queue.pump()
  expect(started).toEqual(['one', 'two'])
  // One agent finishes: the next in the batch starts, and only that one.
  state.running = 2
  queue.pump()
  expect(started).toEqual(['one', 'two', 'three'])
  expect(queue.waitOf('five')).toMatchObject({ position: 2, why: 'agents' })
})

it('lets a delegated start past a busy processor and a nearly full disk, but not a full host or low memory', () => {
  const { state, queue } = host({ pressure: { memory: false, cpu: true, disk: true }, running: 3, limit: 4 })
  expect(queue.enter('routine', () => {})).toBe(false)
  // It passes the routine waiting ahead of it.
  expect(queue.enter('asked', () => {}, undefined, 'delegated')).toBe(true)
  // The host is now full, with the start just let through.
  expect(queue.enter('asked-next', () => {}, undefined, 'delegated')).toBe(false)
  expect(queue.waitOf('asked-next')).toMatchObject({ position: 1, why: 'agents' })
  queue.leave('asked-next')
  queue.leave('asked')
  state.pressure = low
  expect(queue.enter('asked-later', () => {}, undefined, 'delegated')).toBe(false)
  expect(queue.waitOf('asked-later')).toMatchObject({ position: 1, why: 'memory' })
})

it('lets Start now push a delegated thread through a full host, leaving the others in their places', () => {
  const { queue } = host({ running: 3, limit: 3 })
  const how: string[] = []
  for (const taskId of ['a', 'b', 'c'])
    queue.enter(taskId, (admitted) => how.push(`${taskId}:${admitted}`), undefined, 'delegated')
  expect(queue.startNow('b')).toBe(true)
  expect(how).toEqual(['b:start-now'])
  // The caller asks again and is let through although the host is full.
  expect(queue.enter('b', () => {}, undefined, 'delegated')).toBe(true)
  expect(queue.queued()).toEqual(['a', 'c'])
  expect(queue.waitOf('c')).toMatchObject({ position: 2, why: 'agents' })
})

it('moves unattended work that has waited long among the delegated starts, so new requests cannot starve it', () => {
  const { state, queue } = host({ running: 3, limit: 3 })
  queue.enter('routine', () => {})
  state.clock += 60_000
  queue.enter('asked-early', () => {}, undefined, 'delegated')
  expect(queue.queued()).toEqual(['asked-early', 'routine'])
  // A quarter of an hour on, the routine goes by when it joined: ahead of the request made after it, and of new ones.
  state.clock = OVERTAKEN_MS
  queue.pump()
  expect(queue.queued()).toEqual(['routine', 'asked-early'])
  queue.enter('asked-late', () => {}, undefined, 'delegated')
  expect(queue.queued()).toEqual(['routine', 'asked-early', 'asked-late'])
  // With room, a new request still waits behind it rather than passing it.
  state.running = 2
  expect(queue.enter('asked-now', () => {}, undefined, 'delegated')).toBe(false)
  queue.pump()
  expect(queue.queued()).toEqual(['asked-early', 'asked-late', 'asked-now'])
})

it('counts the agents the person started themselves or pushed through, not the ones the line let in', () => {
  const { state, queue } = host({ running: 0, limit: 2 })
  // Two threads an agent started got room; a third waits. The person works in three threads of their own.
  for (const taskId of ['a', 'b', 'c']) queue.enter(taskId, () => {}, undefined, 'delegated')
  state.working = ['a', 'b', 'mine-1', 'mine-2', 'mine-3']
  state.running = 5
  expect(queue.startedByPerson(state.working)).toBe(3)
  // Start now on the third is the person's doing too.
  queue.startNow('c')
  queue.enter('c', () => {}, undefined, 'delegated')
  state.working = [...state.working, 'c']
  expect(queue.startedByPerson(state.working)).toBe(4)
  // A thread the line let in finishes its turn, and the person then writes to it: that turn is theirs.
  state.working = state.working.filter((taskId) => taskId !== 'a')
  state.clock += 60_000
  queue.pump()
  state.working = [...state.working, 'a']
  expect(queue.startedByPerson(state.working)).toBe(5)
})

it('gives no room to a thread that finished its turn and reported back, or that rests between a goal’s turns', () => {
  const chat = () => false
  const sessions = [
    // Finished and reported: its agent rests until the next message.
    { taskId: 'reported', parentId: null, state: 'idle' },
    // A goal between continuations: the next turn asks the line for room again.
    { taskId: 'goal', parentId: null, state: 'idle' },
    // Its own agent rests while a helper it started still runs.
    { taskId: 'helpers', parentId: null, state: 'idle' },
    { taskId: 'helpers', parentId: 'main', state: 'running' },
    { taskId: 'stopped', parentId: null, state: 'stopped' },
    { taskId: 'failed', parentId: null, state: 'failed' },
    { taskId: 'working', parentId: null, state: 'running' },
  ] as const
  expect(threadsAtWork(sessions, chat)).toEqual(['working'])
  const queue = new AdmissionQueue({
    pressure: () => null,
    running: () => agentsAtWork(sessions, chat),
    limit: () => 2,
  })
  queues.push(queue)
  expect(queue.enter('next', () => {}, undefined, 'delegated')).toBe(true)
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

it('moves a waiting start up or to the front of its class, keeping delegated starts ahead, and puts one back by its order', () => {
  const { queue, changed } = host({ pressure: low })
  for (const taskId of ['a', 'b', 'c', 'd']) queue.enter(taskId, () => {})
  queue.enter('asked', () => {}, undefined, 'delegated')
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
  expect(queue.enter('first', () => {}, undefined, 'delegated')).toBe(true)
  expect(queue.enter('second', () => {}, undefined, 'delegated')).toBe(false)
  expect(queue.waitOf('second')).toMatchObject({ why: 'processor' })
  state.loadPerCore = 0.8
  queue.pump()
  expect(queue.queued()).toEqual([])
  expect(queue.enter('third', () => {}, undefined, 'delegated')).toBe(true)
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

it('holds unattended starts while the disk is nearly full, but lets delegated ones through', () => {
  const { queue, state } = host({ pressure: { memory: false, cpu: false, disk: true } })
  expect(queue.enter('routine', () => {}, undefined, 'unattended')).toBe(false)
  expect(queue.waitOf('routine')?.why).toBe('disk')
  expect(queue.enter('asked', () => {}, undefined, 'delegated')).toBe(true)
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
  expect(queue.enter('a', () => {}, undefined, 'delegated')).toBe(false)
  expect(makeRoom).toHaveBeenCalledOnce()
  state.pressure = null
  // Waiting for an agent slot frees nothing: those agents are working.
  expect(queue.enter('b', () => {})).toBe(false)
  expect(makeRoom).toHaveBeenCalledOnce()
})

it('remembers how the line let a turn through, and forgets it for one the person pushed', () => {
  let running = 0
  const queue = new AdmissionQueue({ pressure: () => null, running: () => running, limit: () => 2 })
  queue.enter('routine', () => {})
  queue.enter('started', () => {}, undefined, 'delegated')
  expect(queue.classOf('routine')).toBe('unattended')
  expect(queue.classOf('started')).toBe('delegated')
  expect(queue.classOf('mine')).toBeNull()
  running = 2
  queue.enter('pushed', () => {}, undefined, 'delegated')
  queue.startNow('pushed')
  expect(queue.classOf('pushed')).toBeNull()
  queue.stop()
})

it('does not double-count a newly started agent once working() reports it, and wakes the next waiter on leave()', () => {
  const { state, queue } = host({ running: 0, limit: 2 })
  const started: string[] = []
  const enter = (taskId: string) => {
    const go = () => {
      if (queue.enter(taskId, go, undefined, 'delegated')) {
        started.push(taskId)
        state.running += 1
        state.working = [...state.working, taskId]
      }
    }
    go()
  }
  enter('a')
  // Without pruning granted when working() already includes 'a', running() would read 2 and block 'b'.
  enter('b')
  expect(started).toEqual(['a', 'b'])
  // Now full (2 of 2): 'c' waits. Leaving 'a' before a timer tick wakes 'c' if 'a' held a grant.
  enter('c')
  expect(queue.queued()).toEqual(['c'])
  state.running = 1
  state.working = ['b']
  queue.pump()
  expect(started).toEqual(['a', 'b', 'c'])
})

it('wakes the first waiter when room frees, and wakes two waiters in order on two simultaneous releases without skipping', () => {
  const { state, queue } = host({ running: 3, limit: 2 })
  const woken: string[] = []
  for (const taskId of ['w1', 'w2', 'w3']) {
    const go = () => {
      if (queue.enter(taskId, go, undefined, 'delegated')) {
        woken.push(taskId)
        state.running += 1
        state.working = [...state.working, taskId]
      }
    }
    go()
  }
  expect(woken).toEqual([])
  // Over-limit state (3 of 2) drops to 2 of 2: still full, nobody wakes yet.
  state.running = 2
  queue.pump()
  expect(woken).toEqual([])
  // Two slots free simultaneously (2 -> 0) and two pumps fire back-to-back: w1 and w2 wake in order, w3 stays 1st.
  state.running = 0
  queue.pump()
  queue.pump()
  expect(woken).toEqual(['w1', 'w2'])
  expect(queue.queued()).toEqual(['w3'])
  expect(queue.waitOf('w3')?.position).toBe(1)
})

it('wakes the next waiter immediately when a granted start leaves before running', () => {
  const { queue } = host({ running: 1, limit: 2 })
  expect(queue.enter('a', () => {}, undefined, 'delegated')).toBe(true)
  const woken = vi.fn()
  expect(queue.enter('b', woken, undefined, 'delegated')).toBe(false)
  // 'a' leaves while holding its grant: 'b' wakes immediately without waiting for the 5s timer.
  queue.leave('a')
  expect(woken).toHaveBeenCalledTimes(1)
  expect(queue.queued()).toEqual([])
})

it('does not head-of-line block a delegated start behind an overtaken unattended start held by disk pressure', () => {
  const { state, queue } = host({ pressure: { memory: false, cpu: false, disk: true }, running: 2, limit: 2 })
  queue.enter('routine', () => {}, undefined, 'unattended')
  state.clock = OVERTAKEN_MS
  const delegatedWoken = vi.fn()
  queue.enter('asked', delegatedWoken, undefined, 'delegated')
  // Routine sorts ahead due to OVERTAKEN_MS, yet disk pressure blocks only routine; freeing a slot wakes 'asked'.
  state.running = 1
  queue.pump()
  expect(delegatedWoken).toHaveBeenCalledTimes(1)
  expect(queue.queued()).toEqual(['routine'])
})

it('keeps a thread in line while any of the things waiting on it is still wanted, and wakes each', () => {
  const { state, queue } = host({ running: 4 })
  let goal = true
  const woken: string[] = []
  queue.enter(
    'a',
    () => woken.push('goal'),
    () => goal,
  )
  queue.enter(
    'a',
    () => woken.push('message'),
    () => true,
    'delegated',
  )
  goal = false
  expect(queue.waiting('a')).toBe(true)
  state.running = 0
  queue.pump()
  expect(woken).toEqual(['goal', 'message'])
})

it('does not count an idle thread waiting on pull request checks against agent slots', () => {
  const sessions = [
    { parentId: null, state: 'idle' as const, taskId: 'waiting-on-checks' },
    { parentId: null, state: 'stopped' as const, taskId: 'pr-open-checks-running' },
    { parentId: null, state: 'running' as const, taskId: 'active-agent' },
  ]
  expect(threadsAtWork(sessions, () => false)).toEqual(['active-agent'])
  expect(agentsAtWork(sessions, () => false)).toBe(1)
})
