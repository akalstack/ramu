import { beforeEach, expect, it, vi } from 'vitest'
import { Recordings, type FinishedRecording, type RecordingSource } from '../src/recording/recorder'
import type { ComputerService } from '../src/computer/service'
import { browserSource, deviceSource, FinishedRecordings } from '../src/recording/tools'
import type { DeviceVideoFeed } from '../src/testDevice/deviceVideo'
import { pickFrames, recordingTiming } from '../src/recording/timing'

let now: number
let finished: (FinishedRecording | Error)[]
let recordings: Recordings
const stopped = vi.fn()
const sps = (id: number) => Buffer.from([0x67, 0x64, 0, 0x28, id])
const pps = Buffer.from([0x68, 1])
const picture = Buffer.from([0x65, 1, 2, 3])
/** A device whose frames the test sends itself. */
function device() {
  let emit!: (unit: { key: boolean; nalus: Buffer[] }) => void
  const source: RecordingSource = {
    kind: 'device',
    name: 'iPhone 17',
    open: async (frame) => {
      emit = frame
      return { width: 10, height: 20, stop: stopped }
    },
  }
  const key = (id = 1) => emit({ key: true, nalus: [sps(id), pps, picture] })
  const delta = (bytes = 4) => emit({ key: false, nalus: [Buffer.alloc(bytes, 0x41)] })
  return { source, key, delta }
}
beforeEach(() => {
  vi.useFakeTimers()
  now = 1000
  finished = []
  stopped.mockReset()
  recordings = new Recordings({
    changed: () => {},
    finished: (_recording, result) => void finished.push(result),
    now: () => now,
    limits: { ms: 5000, bytes: 100 },
    encode: {
      h264: async (frames) => ({ data: Buffer.from(String(frames.length)), type: 'mp4' }),
      jpeg: async (frames) => ({ data: Buffer.from(String(frames.length)), type: 'webm' }),
    },
  })
  return () => vi.useRealTimers()
})

it('measures the real frame rate from when frames arrived', () => {
  // Still for two seconds, then a 60-frame burst.
  const times = [0, ...Array.from({ length: 60 }, (_, index) => 2000 + Math.round((index * 1000) / 60))]
  expect(recordingTiming(times, 4000)).toEqual({ frames: 61, seconds: 4, averageFps: 15.3, peakFps: 60 })
  expect(recordingTiming([], 0)).toEqual({ frames: 0, seconds: 0, averageFps: 0, peakFps: 0 })
})

it('picks every frame of a short stretch, and spreads over the frames of a longer one', () => {
  const times = [0, 10, 20, 30, 1000, 1010]
  expect(pickFrames(times, 10, 30, 8)).toEqual([1, 2, 3])
  expect(pickFrames(times, 0, 2000, 3)).toEqual([0, 3, 5])
  expect(pickFrames(times, 0, 2000, 1)).toEqual([0])
  expect(pickFrames(times, 40, 50, 3)).toEqual([])
})

it('starts at the first key frame and stops once, giving its video and true times', async () => {
  const { source, key, delta } = device()
  const { id } = await recordings.start('thread', 'run', source)
  expect(recordings.current('thread')).toMatchObject({ id, kind: 'device', name: 'iPhone 17' })
  delta()
  now += 500
  key()
  now += 16
  delta()
  now += 484
  const [first, second] = await Promise.allSettled([
    recordings.stop('thread', { runId: 'run' }),
    recordings.stop('thread', { runId: 'run' }),
  ])
  expect(first).toMatchObject({
    value: { id, endedBy: 'agent', times: [0, 16], frames: 2, seconds: 0.5, video: { type: 'mp4' } },
  })
  expect(second.status).toBe('rejected')
  expect(finished).toHaveLength(1)
  expect(stopped).toHaveBeenCalledOnce()
  expect(recordings.current('thread')).toBeNull()
  key()
  expect((finished[0] as FinishedRecording).times).toEqual([0, 16])
})

it('ends by itself at its length or size, when the device turns, and with its run or source', async () => {
  const ways: [string, (screen: ReturnType<typeof device>) => unknown][] = [
    ['length', () => vi.advanceTimersByTime(5000)],
    ['size', ({ delta }) => delta(200)],
    ['turned', ({ key }) => key(2)],
    ['run', () => recordings.endRun('thread', 'run')],
    ['source', () => recordings.endSource('thread', 'device')],
  ]
  for (const [endedBy, finish] of ways) {
    const screen = device()
    await recordings.start('thread', 'run', screen.source)
    screen.key()
    finish(screen)
    expect([endedBy, recordings.current('thread')]).toEqual([endedBy, null])
    await vi.advanceTimersByTimeAsync(0)
    expect(finished.at(-1)).toMatchObject({ endedBy, frames: 1 })
  }
  expect(stopped).toHaveBeenCalledTimes(ways.length)
})

it('keeps another run, source or an old Stop from ending it, and allows one per thread', async () => {
  const screen = device()
  const { id } = await recordings.start('thread', 'run', screen.source)
  screen.key()
  await expect(recordings.start('thread', 'run', device().source)).rejects.toThrow(/already recording/)
  await expect(recordings.stop('thread', { runId: 'another' })).rejects.toThrow(/already ended/)
  await expect(recordings.stop('thread', { recordingId: 'older' })).rejects.toThrow(/already ended/)
  recordings.endRun('thread', 'another')
  recordings.endSource('thread', 'browser')
  expect(recordings.current('thread')?.id).toBe(id)
  await recordings.start('second', 'run', device().source)
  expect(await recordings.stop('thread', { recordingId: id })).toMatchObject({ endedBy: 'person' })
  expect(recordings.current('second')).not.toBeNull()
})

it('lets go of a source that opens after the person stopped it, and can record again', async () => {
  let open!: (value: { width: number; height: number; stop(): void }) => void
  const starting = recordings.start('thread', 'run', {
    kind: 'browser',
    name: 'Page',
    open: () => new Promise((resolve) => (open = resolve)),
  })
  const refused = expect(starting).rejects.toThrow(/stopped before it began/)
  await expect(recordings.stop('thread', { recordingId: recordings.current('thread')!.id })).rejects.toThrow(
    /before any picture/,
  )
  open({ width: 1, height: 1, stop: stopped })
  await refused
  expect(stopped).toHaveBeenCalledOnce()
  await recordings.start('thread', 'run', device().source)
  expect(recordings.current('thread')).not.toBeNull()
})

it('frees the thread when its source cannot open', async () => {
  const source: RecordingSource = {
    kind: 'browser',
    name: 'Page',
    open: () => Promise.reject(new Error('No picture')),
  }
  await expect(recordings.start('thread', 'run', source)).rejects.toThrow('No picture')
  expect(recordings.current('thread')).toBeNull()
})

function deviceControl(state: Record<string, unknown>) {
  let send!: (unit: { key: boolean; nalus: Buffer[] }) => void
  const session = { target: { name: 'iPhone 17' }, state }
  const lost = vi.fn()
  const unsubscribe = vi.fn()
  const feed = {
    subscribe: async (listener: typeof send) => {
      send = listener
      return { info: { width: 10, height: 20, scale: 1 }, unsubscribe }
    },
    requestKeyFrame: vi.fn(),
  }
  const source = () =>
    deviceSource(
      { session: () => session } as unknown as ComputerService,
      () => feed as unknown as DeviceVideoFeed,
      'thread',
      'run',
      lost,
    )
  return { session, source, lost, unsubscribe, feed, send: (key = false) => send({ key, nalus: [picture] }) }
}

it('records a device only for the run in control, and keeps no frame once that changes, even there and back', async () => {
  for (const state of [
    { controller: { kind: 'human', deviceId: 'phone' }, generation: 1, paused: false },
    { controller: { kind: 'agent', runId: 'another' }, generation: 1, paused: false },
    { controller: { kind: 'agent', runId: 'run' }, generation: 1, paused: true },
  ])
    expect(() => deviceControl(state).source()).toThrow(/test_device_observe first/)

  const mine = { controller: { kind: 'agent', runId: 'run' }, generation: 1, paused: false }
  for (const change of [
    { controller: { kind: 'human', deviceId: 'phone' }, generation: 2 },
    { controller: mine.controller, generation: 3 },
  ]) {
    const device = deviceControl({ ...mine })
    const frames = vi.fn()
    const source = device.source()
    if (source.kind !== 'device') throw new Error('not a device')
    const opened = await source.open(frames)
    device.send(true)
    Object.assign(device.session.state, change)
    device.send()
    expect(frames).toHaveBeenCalledOnce()
    expect(device.lost).toHaveBeenCalledOnce()
    // A still screen sends nothing, so the change is noticed without a frame too.
    vi.advanceTimersByTime(500)
    expect(device.lost).toHaveBeenCalledTimes(2)
    opened.stop()
    vi.advanceTimersByTime(2000)
    expect(device.lost).toHaveBeenCalledTimes(2)
    expect(device.unsubscribe).toHaveBeenCalledOnce()
  }
})

it('ends a tab’s recording when its access is refused or control came and went between frames', async () => {
  vi.useRealTimers()
  const shot = (sequence: number) => ({ mimeType: 'image/jpeg' as const, data: 'AAAA', width: 4, height: 6, sequence })
  for (const last of [() => Promise.reject(new Error('refused')), async () => ({ frame: shot(3), generation: 2 })]) {
    const answers = [
      async () => ({ frame: null, generation: 1 }),
      async () => ({ frame: shot(1), generation: 1 }),
      async () => ({ frame: shot(2), generation: 1 }),
      last,
    ]
    const asked: number[] = []
    const lost = vi.fn()
    const frames = vi.fn()
    const source = browserSource('Page', (after) => (asked.push(after), answers.shift()!()), lost)
    if (source.kind !== 'browser') throw new Error('not a tab')
    expect(await source.open(frames)).toMatchObject({ width: 4, height: 6 })
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce())
    expect(frames).toHaveBeenCalledTimes(2)
    expect(asked).toEqual([0, 0, 1, 2])
  }
})

it('keeps a video for its thread alone, and says why one could not be made', async () => {
  const video = { id: 'file', name: '', size: 1, mimeType: 'video/mp4', path: '/v' }
  const names: string[] = []
  const kept = new FinishedRecordings(
    async (name) => (names.push(name), video),
    async () => Buffer.from('mp4'),
  )
  const ended = {
    id: 'r',
    threadId: 'thread',
    runId: 'run',
    name: 'My/Page: one',
    kind: 'browser',
    endedBy: 'person',
  } as const
  const made = { ...ended, frames: 2, seconds: 1, averageFps: 2, peakFps: 2, times: [0, 5] }
  expect(await kept.save(ended, { ...made, video: { data: Buffer.from('x'), type: 'mp4' } })).toMatchObject({
    video,
    frames: 2,
    endedBy: 'person',
  })
  expect(names).toEqual(['My Page one.mp4'])
  expect((await kept.get('thread', 'r')).times).toEqual([0, 5])
  await expect(kept.get('another', 'r')).rejects.toThrow(/no longer has/)
  expect(await kept.save(ended, new Error('No picture arrived.'))).toMatchObject({
    error: 'No picture arrived.',
    frames: 0,
  })
})
