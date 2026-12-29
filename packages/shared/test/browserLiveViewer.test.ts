import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  BROWSER_INPUT_BUSY,
  BROWSER_INPUT_REFUSED,
  BrowserInputQueue,
  BrowserViewerInput,
  browserControlNotice,
  readSettled,
  watchBrowserFrames,
} from '../src/browserLiveViewer'
import type { BrowserTabInfo } from '../src/types/browser'
import type { BrowserHumanInput, BrowserLiveFrame } from '../src/browserBridge'
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const image: BrowserLiveFrame = { mimeType: 'image/jpeg', data: 'jpeg', width: 1024, height: 768, sequence: 1 }

it('reads live frames independently without a fixed screenshot delay and ignores late frames after stopping', async () => {
  let finish!: (value: BrowserLiveFrame) => void
  const next = vi
    .fn()
    .mockResolvedValueOnce(image)
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
  const show = vi.fn(),
    ready = vi.fn(),
    fallback = vi.fn()
  const stop = watchBrowserFrames({ next, fallback, show, ready, error: vi.fn() })
  await flush()
  expect(show).toHaveBeenCalledWith(image)
  await vi.advanceTimersByTimeAsync(33)
  expect(next).toHaveBeenLastCalledWith(1)
  stop()
  finish({ ...image, sequence: 2 })
  await flush()
  expect(show).toHaveBeenCalledTimes(1)
  expect(fallback).not.toHaveBeenCalled()
})

it('falls back without a compositor feed but never changes transport to evade an access refusal', async () => {
  const fallback = vi.fn().mockResolvedValue(image)
  const next = vi.fn().mockRejectedValue(new Error('Live browser frames are unavailable'))
  const stop = watchBrowserFrames({ next, fallback, show: vi.fn(), ready: vi.fn(), error: vi.fn() })
  await vi.advanceTimersByTimeAsync(750)
  expect(fallback).toHaveBeenCalledTimes(1)
  stop()
  next.mockRejectedValue(new Error('Pair an owner device to use this host browser.'))
  fallback.mockClear()
  const stop2 = watchBrowserFrames({ next, fallback, show: vi.fn(), ready: vi.fn(), error: vi.fn() })
  await vi.advanceTimersByTimeAsync(750)
  expect(fallback).not.toHaveBeenCalled()
  stop2()
})

it('returns to live frames after a while on screenshots, once the host can stream the page again', async () => {
  const fallback = vi.fn().mockResolvedValue(image)
  const next = vi
    .fn()
    .mockRejectedValueOnce(new Error('The live browser frame is unavailable.'))
    .mockResolvedValue(image)
  const stop = watchBrowserFrames({ next, fallback, show: vi.fn(), ready: vi.fn(), error: vi.fn() })
  await vi.advanceTimersByTimeAsync(9000)
  expect(next).toHaveBeenCalledTimes(1)
  expect(fallback.mock.calls.length).toBeGreaterThan(5)
  await vi.advanceTimersByTimeAsync(1500)
  expect(next).toHaveBeenCalledTimes(2)
  const screenshots = fallback.mock.calls.length
  await vi.advanceTimersByTimeAsync(1000)
  expect(fallback).toHaveBeenCalledTimes(screenshots)
  stop()
})

it('disables input on a stalled frame request and recovers when the connection answers', async () => {
  let finish!: (value: BrowserLiveFrame) => void
  const next = () =>
    new Promise<BrowserLiveFrame>((resolve) => {
      finish = resolve
    })
  const ready = vi.fn()
  const stop = watchBrowserFrames({ next, fallback: vi.fn(), show: vi.fn(), ready, error: vi.fn() })
  await vi.advanceTimersByTimeAsync(5000)
  expect(ready).toHaveBeenLastCalledWith(false)
  finish(image)
  await flush()
  expect(ready).toHaveBeenLastCalledWith(true)
  stop()
})

it('serializes clicks and typing, coalesces adjacent scrolling, and preserves the full displacement', async () => {
  let finish!: () => void
  const sent: BrowserHumanInput[] = []
  const queue = new BrowserInputQueue(async (input) => {
    sent.push(input)
    if (sent.length === 1)
      await new Promise<void>((resolve) => {
        finish = resolve
      })
  })
  const a = queue.push({ kind: 'scroll', x: 0, y: 10 })
  const b = queue.push({ kind: 'scroll', x: 2, y: 20 })
  const c = queue.push({ kind: 'scroll', x: 3, y: 30 })
  const d = queue.push({ kind: 'click', x: 0.5, y: 0.5, button: 'left', clickCount: 1 })
  const e = queue.push({ kind: 'text', text: 'hello' })
  expect(sent).toHaveLength(1)
  finish()
  await Promise.all([a, b, c, d, e])
  expect(sent).toEqual([
    { kind: 'scroll', x: 0, y: 10 },
    { kind: 'scroll', x: 5, y: 50 },
    { kind: 'click', x: 0.5, y: 0.5, button: 'left', clickCount: 1 },
    { kind: 'text', text: 'hello' },
  ])
})

it('keeps the latest pointer position when scrolling merges', async () => {
  let finish!: () => void
  const sent: BrowserHumanInput[] = []
  const queue = new BrowserInputQueue(async (input) => {
    sent.push(input)
    if (sent.length === 1)
      await new Promise<void>((resolve) => {
        finish = resolve
      })
  })
  const jobs = [
    queue.push({ kind: 'scroll', x: 0, y: 1 }),
    queue.push({ kind: 'scroll', x: 0, y: 2, at: { x: 0.1, y: 0.2 } }),
    queue.push({ kind: 'scroll', x: 0, y: 3, at: { x: 0.3, y: 0.4 } }),
  ]
  finish()
  await Promise.all(jobs)
  expect(sent[1]).toEqual({ kind: 'scroll', x: 0, y: 5, at: { x: 0.3, y: 0.4 } })
})

it('keeps the layout a merged scroll was made on, and that it was a finger', async () => {
  let finish!: () => void
  const sent: BrowserHumanInput[] = []
  const queue = new BrowserInputQueue(async (input) => {
    sent.push(input)
    if (sent.length === 1) await new Promise<void>((resolve) => (finish = resolve))
  })
  const on = (layout: number) => ({ layout, width: 390, height: 700 })
  const scroll = (layout: number, y: number) =>
    queue.push({ kind: 'scroll', x: 0, y: 2, at: { x: 0.5, y }, on: on(layout), touch: true })
  const jobs = [scroll(1, 0.1), scroll(1, 0.2), scroll(2, 0.3)]
  finish()
  await Promise.all(jobs)
  expect(sent[1]).toEqual({ kind: 'scroll', x: 0, y: 4, at: { x: 0.5, y: 0.3 }, on: on(2), touch: true })
})

it('drops queued actions on a handoff or uncertain input failure, without replaying mutations', async () => {
  let fail!: (error: Error) => void
  const send = vi.fn(
    () =>
      new Promise<void>((_resolve, reject) => {
        fail = reject
      }),
  )
  const queue = new BrowserInputQueue(send)
  const a = expect(queue.push({ kind: 'key', key: 'Enter' })).rejects.toThrow('disconnected')
  const b = expect(queue.push({ kind: 'text', text: 'must not type' })).rejects.toThrow('disconnected')
  fail(new Error('disconnected'))
  await Promise.all([a, b])
  expect(send).toHaveBeenCalledTimes(1)
  await expect(queue.push({ kind: 'key', key: 'Enter' })).rejects.toThrow('control changed')
})

it('cancels queued input on a control handoff even if an earlier request finishes later', async () => {
  let finish!: () => void
  const send = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  const queue = new BrowserInputQueue(send)
  const active = queue.push({ kind: 'scroll', x: 0, y: 20 })
  const queued = expect(queue.push({ kind: 'key', key: 'Enter' })).rejects.toThrow('control changed')
  queue.close()
  finish()
  await Promise.all([active, queued])
  expect(send).toHaveBeenCalledTimes(1)
})

it('joins adjacent typing into one input', async () => {
  let finish!: () => void
  const sent: BrowserHumanInput[] = []
  const queue = new BrowserInputQueue(async (input) => {
    sent.push(input)
    if (sent.length === 1)
      await new Promise<void>((resolve) => {
        finish = resolve
      })
  })
  const typed = ['m', 'a', 'n', 't', 'a', 'p'].map((text) => queue.push({ kind: 'text', text }))
  finish()
  await Promise.all(typed)
  expect(sent).toEqual([
    { kind: 'text', text: 'm' },
    { kind: 'text', text: 'antap' },
  ])
})

it('sends again after a refusal that ran nothing, while control is still this device’s, and never takes it back', async () => {
  vi.useRealTimers()
  const tab = (change: Partial<BrowserTabInfo>) => ({ generation: 3, ...change }) as BrowserTabInfo
  const sent: [number, BrowserHumanInput][] = []
  let current = tab({ controlledHere: true, generation: 4 })
  let resumed = 0
  const host = {
    send: async (generation: number, input: BrowserHumanInput) => {
      if (generation !== current.generation || current.pausedHere) throw new Error(`Error: ${BROWSER_INPUT_REFUSED}`)
      sent.push([generation, input])
    },
    tab: async () => current,
    resume: async () => {
      resumed++
      current = tab({ controlledHere: true, generation: current.generation + 1 })
      return current
    },
  }
  const viewer = new BrowserViewerInput(3, host, async () => {})
  await viewer.push({ kind: 'text', text: 'a' })
  expect(sent).toEqual([[4, { kind: 'text', text: 'a' }]])
  // A dropped connection paused this device's control: it is taken up again.
  current = tab({ pausedHere: true, generation: 5 })
  await viewer.push({ kind: 'text', text: 'b' })
  expect(resumed).toBe(1)
  expect(sent.at(-1)).toEqual([6, { kind: 'text', text: 'b' }])
  // The agent took control: the refusal stands and nothing is taken back.
  current = tab({ controller: 'agent', controlledHere: false, generation: 7 })
  const refused = await viewer.push({ kind: 'text', text: 'c' }).catch((error: unknown) => error)
  expect(browserControlNotice(refused)).toBe(true)
  expect(resumed).toBe(1)
  // A busy tab is waited for; a later gesture starts afresh after a failure.
  current = tab({ controlledHere: true, generation: 7 })
  viewer.sync(7)
  let busy = 1
  host.send = async (generation, input) => {
    if (busy-- > 0) throw new Error(BROWSER_INPUT_BUSY)
    sent.push([generation, input])
  }
  await viewer.push({ kind: 'key', key: 'Enter' })
  expect(sent.at(-1)).toEqual([7, { kind: 'key', key: 'Enter' }])
  expect(browserControlNotice(new Error('Navigation failed'))).toBe(false)
})

it('takes the next frame without an error when control changes during a frame request', async () => {
  const errors: string[] = []
  let calls = 0
  const stop = watchBrowserFrames({
    next: async () => {
      if (++calls === 1) throw new Error('Browser control changed while waiting. Inspect the page again.')
      return image
    },
    fallback: async () => image,
    show: () => {},
    ready: () => {},
    error: (message) => errors.push(message),
  })
  await flush()
  await vi.advanceTimersByTimeAsync(200)
  await flush()
  stop()
  expect(calls).toBeGreaterThanOrEqual(2)
  expect(errors.filter(Boolean)).toEqual([])
})

it('takes a missed picture again quietly, and says so only when the next one fails too', async () => {
  const error = vi.fn()
  const late = new Error('page.screenshot: Timeout 5000ms exceeded.')
  const next = vi.fn().mockRejectedValue(new Error('Live browser frames are unavailable'))
  const fallback = vi.fn().mockRejectedValueOnce(late).mockResolvedValueOnce(image).mockRejectedValue(late)
  const stop = watchBrowserFrames({ next, fallback, show: vi.fn(), ready: vi.fn(), error })
  await vi.advanceTimersByTimeAsync(1000)
  expect(fallback).toHaveBeenCalledTimes(2)
  expect(error.mock.calls.filter(([message]) => message)).toEqual([])
  await vi.advanceTimersByTimeAsync(2000)
  expect(error).toHaveBeenCalledWith(late.message)
  stop()
})

it('reads a page again when it changed meanwhile, and passes any other refusal on at once', async () => {
  const wait = async () => {}
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error('The page or its controller changed. Take a new snapshot first.'))
    .mockRejectedValueOnce(new Error('Wait for the current browser operation to finish, then inspect again.'))
    .mockResolvedValue('page')
  await expect(readSettled(read, wait)).resolves.toBe('page')
  const refused = vi.fn().mockRejectedValue(new Error('This tab was closed.'))
  await expect(readSettled(refused, wait)).rejects.toThrow('This tab was closed.')
  expect(refused).toHaveBeenCalledTimes(1)
})
