import { afterEach, expect, it, vi } from 'vitest'
import {
  AdmissionQueue,
  OVERTAKEN_MS,
  PROCESSOR_WAIT_MS,
  threadsAtWork,
  type AdmissionClass,
} from '../src/background/admission'
import type { RoomShort } from '../src/background/roomWatch'
import { testRoom } from './testRoom'

const queues: AdmissionQueue[] = []
afterEach(() => {
  for (const queue of queues.splice(0)) queue.stop()
})

function host(short: RoomShort | null = null) {
  const room = testRoom(short)
  const state = { clock: 0, working: [] as string[] }
  const changed = vi.fn()
  const queue = new AdmissionQueue({ room, working: () => state.working }, changed, () => state.clock)
  queues.push(queue)
  /** Asks for a start as its caller does: again each time its turn comes. */
  const started: string[] = []
  const start = (taskId: string, kind?: AdmissionClass) => {
    const go = () => {
      if (queue.enter(taskId, go, undefined, kind)) started.push(taskId)
    }
    go()
  }
  return { room, state, queue, changed, started, start }
}

const low: RoomShort = { why: 'memory' }
const busy: RoomShort = { why: 'processor' }

it('lets any number of starts through at once while the host has room', () => {
  const { room, queue, started, start } = host()
  for (let index = 0; index < 12; index += 1) start(`t${index}`)
  expect(started).toHaveLength(12)
  expect(queue.queued()).toEqual([])
  expect(room.taken).toHaveLength(12)
})

it('holds starts in order while the host is short, and starts them all in that order once it is not', () => {
  const { room, queue, changed, started, start } = host(low)
  start('routine')
  start('split-part')
  expect(started).toEqual([])
  expect(queue.queued()).toEqual(['routine', 'split-part'])
  expect(queue.waiting('routine')).toBe(true)
  expect(changed).toHaveBeenCalled()
  room.now = null
  queue.pump()
  expect(started).toEqual(['routine', 'split-part'])
  expect(queue.queued()).toEqual([])
})

it('keeps newcomers behind the line even when room appears between checks', () => {
  const { room, queue } = host(busy)
  expect(queue.enter('first', () => {})).toBe(false)
  room.now = null
  // A new start does not jump ahead of the one already waiting.
  expect(queue.enter('second', () => {})).toBe(false)
  expect(queue.queued()).toEqual(['first', 'second'])
})

it('lets Start now through ahead of the line and past the pressure', () => {
  const { queue } = host(low)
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
  const { room, queue } = host(low)
  let wanted = true
  queue.enter(
    'goal',
    () => {},
    () => wanted,
  )
  wanted = false
  room.now = null
  queue.pump()
  expect(queue.queued()).toEqual([])
  expect(queue.waiting('goal')).toBe(false)
})

it('resolves a wait once there is room, and gives up its place when cancelled', async () => {
  const { room, queue } = host(low)
  const abort = new AbortController()
  const cancelled = queue.wait('a', abort.signal)
  const waiting = queue.wait('b')
  abort.abort()
  await expect(cancelled).rejects.toThrow(/Stopped waiting/)
  expect(queue.queued()).toEqual(['b'])
  room.now = null
  queue.pump()
  await expect(waiting).resolves.toBeUndefined()
})

it('stops saying a start waits once it is no longer wanted, and Start now on it starts nothing', () => {
  const { queue } = host(low)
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

it('says why a start waits, on which disk, and where it is in line', () => {
  const { room, queue } = host({ why: 'disk', disk: 'Drive' })
  queue.enter('a', () => {})
  queue.enter('b', () => {})
  expect(queue.waitOf('b')).toEqual({ position: 2, why: 'disk', disk: 'Drive', since: 0 })
  room.now = busy
  expect(queue.waitOf('a')).toMatchObject({ position: 1, why: 'processor' })
  // About to start: it keeps the last reason rather than none.
  room.now = null
  expect(queue.waitOf('a')).toMatchObject({ why: 'processor' })
  expect(queue.waitOf('not-waiting')).toBeNull()
})

it('holds only the starts whose own disk is full', () => {
  const room = testRoom()
  const queue = new AdmissionQueue({
    room: { ...room, short: (work) => (work?.folder === '/Volumes/Drive/app' ? { why: 'disk', disk: 'Drive' } : null) },
    folderOf: (taskId) => (taskId === 'on-drive' ? '/Volumes/Drive/app' : '/Users/me/app'),
  })
  queues.push(queue)
  expect(queue.enter('on-drive', () => {})).toBe(false)
  expect(queue.enter('at-home', () => {})).toBe(true)
  expect(queue.queued()).toEqual(['on-drive'])
})

it('puts threads an agent started for the person ahead of unattended ones, first come first served within each', () => {
  const { room, queue, started, start } = host(low)
  start('routine')
  start('asked-1', 'delegated')
  start('goal')
  start('asked-2', 'delegated')
  expect(queue.queued()).toEqual(['asked-1', 'asked-2', 'routine', 'goal'])
  expect(queue.waitOf('asked-2')).toMatchObject({ position: 2, why: 'memory' })
  room.now = null
  queue.pump()
  expect(started).toEqual(['asked-1', 'asked-2', 'routine', 'goal'])
})

it('lets Start now push a delegated thread through, leaving the others in their places', () => {
  const { queue } = host(low)
  const how: string[] = []
  for (const taskId of ['a', 'b', 'c'])
    queue.enter(taskId, (admitted) => how.push(`${taskId}:${admitted}`), undefined, 'delegated')
  expect(queue.startNow('b')).toBe(true)
  expect(how).toEqual(['b:start-now'])
  // The caller asks again and is let through although the host is short of memory.
  expect(queue.enter('b', () => {}, undefined, 'delegated')).toBe(true)
  expect(queue.queued()).toEqual(['a', 'c'])
  expect(queue.waitOf('c')).toMatchObject({ position: 2, why: 'memory' })
})

it('moves unattended work that has waited long among the delegated starts, so new requests cannot starve it', () => {
  const { room, state, queue, started, start } = host(low)
  start('routine')
  state.clock += 60_000
  start('asked-early', 'delegated')
  expect(queue.queued()).toEqual(['asked-early', 'routine'])
  // A quarter of an hour on, the routine goes by when it joined: ahead of the request made after it, and of new ones.
  state.clock = OVERTAKEN_MS
  queue.pump()
  expect(queue.queued()).toEqual(['routine', 'asked-early'])
  start('asked-late', 'delegated')
  // With room, a new request still waits behind them rather than passing them.
  room.now = null
  start('asked-now', 'delegated')
  expect(started).toEqual([])
  queue.pump()
  expect(started).toEqual(['routine', 'asked-early', 'asked-late', 'asked-now'])
})

it('counts no thread at work that finished its turn and reported back, or that rests between a goal’s turns', () => {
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
})

it('lets a start held only by a busy processor go after a while, sooner when the person asked for it, never one held by memory', () => {
  const { room, state, queue, started, start } = host(busy)
  start('routine')
  start('asked', 'delegated')
  state.clock = PROCESSOR_WAIT_MS.delegated
  queue.pump()
  expect(started).toEqual(['asked'])
  state.clock = PROCESSOR_WAIT_MS.unattended - 1
  queue.pump()
  expect(started).toEqual(['asked'])
  state.clock += 1
  queue.pump()
  expect(started).toEqual(['asked', 'routine'])
  room.now = low
  start('memory')
  state.clock += 10 * PROCESSOR_WAIT_MS.unattended
  queue.pump()
  expect(started).toEqual(['asked', 'routine'])
})

it('tells a woken start whether the line gave it room or the person chose Start now', () => {
  const { room, queue } = host(low)
  const how: string[] = []
  queue.enter('a', (admitted) => how.push(`a:${admitted}`))
  queue.enter('b', (admitted) => how.push(`b:${admitted}`))
  queue.startNow('b')
  room.now = null
  queue.pump()
  expect(how).toEqual(['b:start-now', 'a:room'])
})

it('moves a waiting start up or to the front of its class, keeping delegated starts ahead, and puts one back by its order', () => {
  const { queue, changed } = host(low)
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

it('says how many more agents could start here after the line, and none while something waits or is short', () => {
  const { room, queue } = host()
  room.fits = 3
  expect(queue.spare()).toBe(3)
  room.now = low
  expect(queue.spare()).toBe(0)
  queue.enter('waiting', () => {})
  room.now = null
  expect(queue.spare()).toBe(0)
})

it('counts the host as under heavy load while it is short of something or has more work than cores', () => {
  const { room, queue } = host()
  expect(queue.heavyLoad()).toBe(false)
  room.busy = true
  expect(queue.heavyLoad()).toBe(true)
  room.busy = false
  room.now = busy
  expect(queue.heavyLoad()).toBe(true)
})

it('asks idle work to give memory back when a start has to wait for it, and not when it waits for anything else', () => {
  const makeRoom = vi.fn()
  const room = testRoom(low)
  const queue = new AdmissionQueue({ room, makeRoom })
  queues.push(queue)
  expect(queue.enter('a', () => {}, undefined, 'delegated')).toBe(false)
  expect(makeRoom).toHaveBeenCalledOnce()
  room.now = busy
  expect(queue.enter('b', () => {})).toBe(false)
  expect(makeRoom).toHaveBeenCalledOnce()
})

it('remembers how the line let a turn through, and forgets it for one the person pushed or once it ended', () => {
  const { room, state, queue } = host()
  queue.enter('routine', () => {})
  queue.enter('started', () => {}, undefined, 'delegated')
  expect(queue.classOf('routine')).toBe('unattended')
  expect(queue.classOf('started')).toBe('delegated')
  expect(queue.classOf('mine')).toBeNull()
  room.now = low
  queue.enter('pushed', () => {}, undefined, 'delegated')
  queue.startNow('pushed')
  expect(queue.classOf('pushed')).toBeNull()
  // The routine's turn ends, and the person writes to that thread next: that turn is theirs.
  state.working = ['started']
  state.clock += 60_000
  queue.pump()
  expect(queue.classOf('routine')).toBeNull()
  expect(queue.classOf('started')).toBe('delegated')
})

it('keeps a thread in line while any of the things waiting on it is still wanted, and wakes each', () => {
  const { room, queue } = host(low)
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
  room.now = null
  queue.pump()
  expect(woken).toEqual(['goal', 'message'])
})

it('does not count an idle thread waiting on pull request checks as at work', () => {
  const sessions = [
    { parentId: null, state: 'idle' as const, taskId: 'waiting-on-checks' },
    { parentId: null, state: 'stopped' as const, taskId: 'pr-open-checks-running' },
    { parentId: null, state: 'running' as const, taskId: 'active-agent' },
  ]
  expect(threadsAtWork(sessions, () => false)).toEqual(['active-agent'])
})
