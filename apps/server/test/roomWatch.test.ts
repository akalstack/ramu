import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CpuReading } from '@ramu/shared/resources'
import { AdmissionQueue, PROCESSOR_WAIT_MS } from '../src/background/admission'
import { CommandQueue } from '../src/background/commandQueue'
import { diskName, diskOf } from '../src/background/disks'
import { LOADED_SPACING_MS, ROOM_TICK_MS, RoomWatch } from '../src/background/roomWatch'

const GB = 1024 ** 3
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

/** A computer with 16 GB, 10 cores, a 228 GB disk of its own and a 466 GB one called Drive; nothing real is read. */
function computer() {
  const state = {
    clock: 0,
    free: 12 * GB,
    swapped: 0,
    level: 'normal' as 'normal' | 'warn' | 'critical' | null,
    cpu: { used: 0.2, loadPerCore: 0.3 } as CpuReading,
    ownFree: 60 * GB,
    driveFree: 100 * GB,
  }
  const diskFull = vi.fn()
  const changed = vi.fn()
  const watch = new RoomWatch(
    {
      memory: async () => ({ totalBytes: 16 * GB, availableBytes: state.free, swapOutBytes: state.swapped }),
      memoryLevel: async () => state.level,
      cpu: () => state.cpu,
      disk: async (folder) =>
        folder?.startsWith('/Volumes/Drive')
          ? { id: '2', name: 'Drive', space: { freeBytes: state.driveFree, totalBytes: 466 * GB } }
          : { id: '1', space: { freeBytes: state.ownFree, totalBytes: 228 * GB } },
      folders: () => ['/Volumes/Drive/.ramu/worktrees', '/Users/me/app'],
      busy: () => true,
      diskFull,
      changed,
    },
    () => state.clock,
  )
  const starts = new AdmissionQueue(
    {
      room: watch,
      folderOf: (taskId) => (taskId.startsWith('drive') ? `/Volumes/Drive/.ramu/worktrees/${taskId}` : '/Users/me/app'),
    },
    () => {},
    () => state.clock,
  )
  const commands = new CommandQueue(
    watch,
    () => {},
    () => state.clock,
  )
  stops.push(() => starts.stop())
  const started: { taskId: string; at: number }[] = []
  const start = (taskId: string, kind: 'delegated' | 'unattended' = 'unattended') => {
    const go = () => {
      if (starts.enter(taskId, go, undefined, kind)) started.push({ taskId, at: state.clock })
    }
    go()
  }
  const ran: string[] = []
  const run = (taskId: string) =>
    void commands.acquire({ taskId, sessionId: `s-${taskId}`, command: 'pnpm install' }).then((room) => {
      ran.push(taskId)
      return room
    })
  /** Reads the host for this long, as the service does. */
  const pass = async (ms: number) => {
    for (const end = state.clock + ms; state.clock < end;) {
      state.clock += ROOM_TICK_MS
      await watch.tick()
      commands.pump()
      starts.pump()
      await Promise.resolve()
    }
  }
  return { state, watch, starts, commands, started, start, ran, run, pass, diskFull, changed }
}

describe('a calm host', () => {
  it('lets many agents and heavy commands start, as far as their likely use fits beside what is free', async () => {
    const { started, start, run, ran, pass, state } = computer()
    await pass(ROOM_TICK_MS)
    for (let index = 0; index < 5; index += 1) start(`t${index}`)
    run('build')
    run('test')
    await Promise.resolve()
    expect(started).toHaveLength(5)
    expect(ran).toEqual(['build', 'test'])
    // What they turned out to use shows in the next readings, and more follow with nothing in the way.
    state.free = 7 * GB
    for (let index = 5; index < 12; index += 1) start(`t${index}`)
    await pass(120_000)
    expect(started).toHaveLength(12)
  })

  it('does not hand a host with little to spare a whole line before the first of it shows', async () => {
    const { state, started, start, pass, watch } = computer()
    state.free = 3.2 * GB
    await pass(ROOM_TICK_MS)
    for (const taskId of ['a', 'b', 'c', 'd']) start(taskId)
    expect(started.map((entry) => entry.taskId)).toEqual(['a'])
    expect(watch.short()).toBeNull()
    expect(watch.spaced('agent')).toBe('memory')
    // The first took a gigabyte: the next fits only once something is given back.
    await pass(60_000)
    expect(started.length).toBeGreaterThan(1)
    expect(started[1]!.at - started[0]!.at).toBeGreaterThanOrEqual(2 * ROOM_TICK_MS)
  })
})

describe('a host under pressure', () => {
  it('holds starts and commands while memory is short, and one heavy command still runs', async () => {
    const { state, started, start, ran, run, pass, starts, commands } = computer()
    state.level = 'warn'
    await pass(2 * ROOM_TICK_MS)
    start('a')
    run('one')
    run('two')
    await pass(30 * 60_000)
    expect(started).toEqual([])
    expect(starts.waitOf('a')).toMatchObject({ why: 'memory', position: 1 })
    // Only heavy work waits on heavy work here, and it never all stands still.
    expect(ran).toEqual(['one'])
    commands.leave('s-one')
    await pass(ROOM_TICK_MS)
    expect(ran).toEqual(['one', 'two'])
  })

  it('counts fast writing to swap as memory running short, before the system says so', async () => {
    const { state, watch, pass } = computer()
    for (let index = 0; index < 4; index += 1) {
      state.swapped += 300 * 1024 ** 2
      await pass(ROOM_TICK_MS)
    }
    expect(watch.short()).toEqual({ why: 'memory' })
    await pass(120_000)
    expect(watch.short()).toBeNull()
  })

  it('releases the line in order and apart once the pressure is over', async () => {
    const { state, started, start, pass } = computer()
    state.cpu = { used: 1, loadPerCore: 3.8 }
    await pass(2 * ROOM_TICK_MS)
    start('routine')
    start('goal')
    start('asked', 'delegated')
    await pass(60_000)
    expect(started).toEqual([])
    // Calmer, but still with more work than cores: one at a time.
    state.cpu = { used: 0.6, loadPerCore: 0.7 }
    await pass(10 * 60_000)
    expect(started.map((entry) => entry.taskId)).toEqual(['asked', 'routine', 'goal'])
  })

  it('keeps starts apart while the load stays above the cores, also once a busy processor’s wait is over', async () => {
    const { state, started, start, pass } = computer()
    state.cpu = { used: 1, loadPerCore: 3.8 }
    await pass(2 * ROOM_TICK_MS)
    for (const taskId of ['a', 'b', 'c']) start(taskId)
    await pass(PROCESSOR_WAIT_MS.unattended + 5 * 60_000)
    expect(started.map((entry) => entry.taskId)).toEqual(['a', 'b', 'c'])
    expect(started[1]!.at - started[0]!.at).toBeGreaterThanOrEqual(LOADED_SPACING_MS)
    expect(started[2]!.at - started[1]!.at).toBeGreaterThanOrEqual(LOADED_SPACING_MS)
  })

  it('does not flip on and off around a limit', async () => {
    const { state, watch, pass, changed } = computer()
    state.level = null
    await pass(ROOM_TICK_MS)
    changed.mockClear()
    // Free memory swings a little over and under the line it counts as low at.
    const line = 1.6 * GB
    for (let index = 0; index < 60; index += 1) {
      state.free = index % 2 ? line * 1.05 : line * 0.95
      await pass(ROOM_TICK_MS)
    }
    expect(changed.mock.calls.length).toBeLessThanOrEqual(1)
    // The same around the disk's line: once full, it stays full until there is clearly room.
    changed.mockClear()
    for (let index = 0; index < 60; index += 1) {
      state.driveFree = index % 2 ? 9.6 * GB : 9 * GB
      await pass(ROOM_TICK_MS)
    }
    expect(changed.mock.calls.length).toBeLessThanOrEqual(1)
    expect(watch.short({ kind: 'agent', folder: '/Volumes/Drive/.ramu/worktrees/t' })).toEqual({
      why: 'disk',
      disk: 'Drive',
    })
    state.driveFree = 20 * GB
    await pass(ROOM_TICK_MS)
    expect(watch.fullDisk()).toBeNull()
  })
})

describe('a disk nearly full', () => {
  it('holds only the work written to it, by its name, after freeing what is safe', async () => {
    const { state, started, start, starts, pass, diskFull } = computer()
    state.driveFree = 5 * GB
    await pass(ROOM_TICK_MS)
    expect(diskFull).toHaveBeenCalledOnce()
    start('drive-task')
    start('home-task')
    expect(started.map((entry) => entry.taskId)).toEqual(['home-task'])
    expect(starts.waitOf('drive-task')).toMatchObject({ why: 'disk', disk: 'Drive' })
    state.driveFree = 40 * GB
    await pass(3 * ROOM_TICK_MS)
    expect(started.map((entry) => entry.taskId)).toEqual(['home-task', 'drive-task'])
    // It is asked for once each time the disk fills up, not at every reading.
    expect(diskFull).toHaveBeenCalledOnce()
  })

  it('holds everything while the disk with Ramu’s data is the full one', async () => {
    const { state, started, start, starts, pass } = computer()
    state.ownFree = 3 * GB
    await pass(ROOM_TICK_MS)
    start('drive-task')
    start('home-task')
    expect(started).toEqual([])
    expect(starts.waitOf('drive-task')).toMatchObject({ why: 'disk' })
    expect(starts.waitOf('drive-task')).not.toHaveProperty('disk')
  })

  it('names a disk by where it is mounted, and not the system’s own', () => {
    expect(diskName('/Volumes/Drive', 'darwin')).toBe('Drive')
    expect(diskName('/media/me/Backup', 'linux')).toBe('Backup')
    expect(diskName('/mnt/data', 'linux')).toBe('data')
    expect(diskName('/', 'darwin')).toBeUndefined()
    expect(diskName('/System/Volumes/Data', 'darwin')).toBeUndefined()
    expect(diskName('/home', 'linux')).toBeUndefined()
    expect(diskName('D:\\', 'win32', 'C:\\')).toBe('D:')
    expect(diskName('C:\\', 'win32', 'C:\\')).toBeUndefined()
  })

  it('reads the disk of a folder that does not exist yet', async () => {
    const disk = await diskOf(`${process.cwd()}/not-made-yet/deeper`)
    expect(disk?.space.totalBytes).toBeGreaterThan(0)
    expect((await diskOf(process.cwd()))?.id).toBe(disk?.id)
  })
})
