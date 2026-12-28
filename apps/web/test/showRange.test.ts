// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { showRange } from '../src/lib/showRange'

// A view 600px high whose first 100px the find bar covers, over a page as tall as `page`; `place` is where the words are.
let view: HTMLElement
let page = 0
let place = 0
let top = 0
let now = 0
let frames: (() => void)[] = []
const range = { startContainer: {} as Node, getBoundingClientRect: () => box() } as unknown as Range
const box = () => ({ top: place - top, bottom: place - top + 20, left: 0, right: 10, height: 20, width: 10 }) as DOMRect
const run = (count: number, each?: (frame: number) => void) => {
  for (let frame = 0; frame < count; frame++) {
    each?.(frame)
    now += 16
    const next = frames
    frames = []
    next.forEach((call) => call())
  }
}
const middle = () => box().top + 10

beforeEach(() => {
  page = 100_000
  place = 50_000
  top = 90_000
  now = 0
  frames = []
  view = document.body.appendChild(document.createElement('div'))
  view.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 800 }) as DOMRect
  Object.defineProperty(view, 'scrollTop', {
    get: () => top,
    set: (value: number) => (top = Math.max(0, Math.min(value, page - 600))),
  })
  ;(range as { startContainer: Node }).startContainer = view.appendChild(document.createTextNode('found'))
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('requestAnimationFrame', (call: () => void) => frames.push(call))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  view.remove()
})

it('jumps to a far place, in the middle of what the bar leaves clear', () => {
  const onEnd = vi.fn()
  showRange({ viewport: view, covered: () => 100, find: () => range, onEnd })
  run(1)
  expect(middle()).toBe(350)
  run(30)
  expect(onEnd).toHaveBeenCalledExactlyOnceWith(false)
})

it('glides to a near one', () => {
  place = 90_550
  showRange({ viewport: view, find: () => range })
  run(1)
  expect(middle()).toBeLessThan(560)
  expect(middle()).toBeGreaterThan(300)
  run(120)
  expect(middle()).toBeCloseTo(300, 0)
})

it('follows a place that moves as rows above it are measured', () => {
  showRange({ viewport: view, find: () => range })
  run(60, (frame) => {
    if (frame % 10 === 5 && frame < 40) place += 700
  })
  expect(middle()).toBeCloseTo(300, 0)
})

it('waits for a fold that opens late, and says when a place is never drawn', () => {
  let drawn = false
  const onLost = vi.fn()
  showRange({ viewport: view, find: () => (drawn ? range : null), onLost })
  run(60)
  expect(top).toBe(90_000)
  drawn = true
  run(40)
  expect(middle()).toBeCloseTo(300, 0)
  expect(onLost).not.toHaveBeenCalled()
  showRange({ viewport: view, find: () => null, onLost })
  run(200)
  expect(onLost).toHaveBeenCalledOnce()
})

it('leaves the view to the person once they scroll', () => {
  const onEnd = vi.fn()
  showRange({ viewport: view, find: () => range, onEnd })
  run(2)
  view.dispatchEvent(new Event('wheel'))
  top = 10_000
  run(30)
  expect(top).toBe(10_000)
  expect(onEnd).toHaveBeenCalledExactlyOnceWith(true)
})

it('settles for the end of the page when the place cannot reach the middle', () => {
  place = page - 30
  const onEnd = vi.fn()
  showRange({ viewport: view, find: () => range, onEnd })
  run(60)
  expect(top).toBe(page - 600)
  expect(onEnd).toHaveBeenCalledWith(false)
})
