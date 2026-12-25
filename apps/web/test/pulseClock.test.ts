import { afterEach, expect, it, vi } from 'vitest'
import { PULSE, WORKING_PULSE } from '@ramu/shared/tokens'
import { pulsePhase } from '@ramu/shared/pulse'
import { installPulseClock, pulseCurve } from '../src/lib/pulseClock'

/** A window whose clock reads `now` where the wall clock reads `wall`, and the animations CSS would start in it. */
function open(wall: number, now: number) {
  const time = { wall, now }
  const running: Animation[] = []
  const doc = Object.assign(new EventTarget(), {
    getAnimations: () => running,
    visibilityState: 'visible' as DocumentVisibilityState,
  })
  const win = new EventTarget()
  vi.spyOn(Date, 'now').mockImplementation(() => time.wall)
  vi.spyOn(performance, 'now').mockImplementation(() => time.now)
  installPulseClock(doc, win as unknown as Window, { setProperty: () => {} })
  return {
    doc,
    win,
    pass(ms: number, asleep = 0) {
      time.wall += ms + asleep
      time.now += ms
    },
    mount(animationName = 'pulse', delay = 0, startup = false) {
      const effect = { target: { matches: () => startup }, getTiming: () => ({ delay }) }
      const animation = { animationName, playState: 'running', startTime: time.now, effect } as unknown as Animation
      running.push(animation)
      const event = Object.assign(new Event('animationstart'), { animationName })
      Object.defineProperty(event, 'target', { value: { closest: () => null, getAnimations: () => [animation] } })
      doc.dispatchEvent(event)
      return animation
    },
    phase(animation: Animation, periodMs: number = PULSE.periodMs) {
      const delay = Number((animation.effect as KeyframeEffect).getTiming().delay)
      return pulsePhase(time.now - Number(animation.startTime) - delay, periodMs)
    },
  }
}
const WALL = 1_797_000_000_300
afterEach(() => vi.restoreAllMocks())

it('marks and labels that appear at different moments stand at the wall clock’s phase', () => {
  const window = open(WALL, 5_000)
  const first = window.mount()
  window.pass(730)
  const second = window.mount()
  window.pass(411)
  const label = window.mount('working-glow', -987)
  for (const each of [first, second]) expect(window.phase(each)).toBeCloseTo(pulsePhase(WALL + 1141), 6)
  // Words have their own, slower cycle.
  const { periodMs } = WORKING_PULSE
  expect(window.phase(label, periodMs)).toBeCloseTo(pulsePhase(WALL + 1141, periodMs), 6)
})

it('two windows opened at different times agree', () => {
  const one = open(WALL, 90_000)
  const a = one.phase(one.mount())
  const two = open(WALL, 1_234)
  expect(two.phase(two.mount())).toBeCloseTo(a, 6)
})

it('keeps a stagger, and leaves other animations and the startup dot alone', () => {
  const window = open(WALL, 5_000)
  const lead = window.phase(window.mount())
  const behind = window.phase(window.mount('pulse', 160))
  expect(lead - behind).toBeCloseTo(160 / PULSE.periodMs, 6)
  expect(window.mount('spin').startTime).toBe(5_000)
  expect(window.mount('pulse', 0, true).startTime).toBe(5_000)
})

it('a clock that has not drifted moves nothing; after sleep every pulse is set again', () => {
  const window = open(WALL, 5_000)
  const mark = window.mount()
  const start = mark.startTime
  window.pass(60_000, 3)
  window.win.dispatchEvent(new Event('focus'))
  expect(mark.startTime).toBe(start)
  window.pass(0, 3_600_700)
  window.doc.dispatchEvent(new Event('visibilitychange'))
  expect(window.phase(mark)).toBeCloseTo(pulsePhase(WALL + 60_000 + 3 + 3_600_700), 6)
})

it('a pulse changes 30 times a second on one shared beat, and still eases in and out', () => {
  for (const { periodMs } of [PULSE, WORKING_PULSE]) {
    const stairs = [...pulseCurve(periodMs).matchAll(/([\d.]+) ([\d.]+)% ([\d.]+)%/g)].map((s) =>
      s.slice(1).map(Number),
    )
    // Both cycles start at the wall clock's zero, so equal steps fall on the same frames.
    expect(periodMs / 2 / stairs.length).toBeCloseTo(1000 / 30, 6)
    expect([stairs[0]![1], stairs.at(-1)![2]]).toEqual([0, 100])
    stairs.slice(1).forEach(([value, from], i) => {
      expect(from).toBe(stairs[i]![2])
      // No step is big enough to see.
      expect(value! - stairs[i]![0]!).toBeGreaterThan(0)
      expect((value! - stairs[i]![0]!) * (1 - PULSE.minOpacity)).toBeLessThan(0.035)
      expect(value! + stairs.at(-2 - i)![0]!).toBeCloseTo(1, 3)
    })
  }
})
