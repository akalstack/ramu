import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { StatusLineState } from '@ramu/shared/chat/turnHeadline'
import { TurnStatus } from '../src/views/agent/components/TurnStatus'
import { createTurnClock, type TurnClock } from '../src/views/agent/lib/turnClock'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const clockAt = (shown: boolean): TurnClock => ({ ...createTurnClock(), shown: () => shown })
const draw = (state: StatusLineState, shown: boolean) => {
  vi.useFakeTimers()
  vi.setSystemTime(7_500_000)
  const html = renderToStaticMarkup(createElement(TurnStatus, { state, clock: clockAt(shown), since: 1 }))
  // The shimmer draws the words a second time over themselves.
  const words = html.replace(/<[^>]*>/g, '')
  return { text: words.slice(0, words.length / 2), live: /aria-live="(\w+)"/.exec(html)?.[1] }
}

it('leaves the time to the top of the turn while that is in view', () => {
  expect(draw({ goal: true }, true)).toEqual({ text: '', live: undefined })
  expect(draw({}, true).text).toBe('')
  expect(draw({ thinking: true }, true).text).toBe('Thinking')
})

it('counts the goal’s time once the top of the turn is out of view, without reading it out each second', () => {
  expect(draw({ goal: true }, false)).toEqual({ text: 'Working on goal for 2h 04m', live: 'off' })
  expect(draw({ compacting: true }, false).text).toBe('Compacting context… · 2h 04m')
  expect(draw({ call: 'Run tests' }, false).text).toBe('Run tests · 2h 04m')
  expect(draw({ waitingOn: [{ name: 'Explore' }] }, false).text).toBe('Waiting on Explore · 2h 04m')
})

it('says why a turn is not moving, that a message is on its way, and what an absent host last knew', () => {
  expect(draw({ held: 'Waiting for the screen' }, false)).toEqual({ text: 'Waiting for the screen', live: 'polite' })
  expect(draw({ sending: true }, false).text).toBe('Sending…')
  expect(draw({ starting: true }, false).text).toBe('Starting…')
  expect(draw({ offline: true, goal: true }, false).text).toBe('Last known · Working on goal')
  expect(draw({ offline: true }, true).text).toBe('')
})

it('knows whether the counting line is in view, and that one taken off the page is not', () => {
  let report: (entries: { isIntersecting: boolean }[]) => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof report) {
        report = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const clock = createTurnClock()
  const changed = vi.fn()
  clock.subscribe(changed)
  expect(clock.shown()).toBe(false)
  const leave = clock.row({} as Element)
  expect(clock.shown()).toBe(true)
  report([{ isIntersecting: false }])
  expect(clock.shown()).toBe(false)
  report([{ isIntersecting: true }])
  leave?.()
  expect(clock.shown()).toBe(false)
  expect(disconnect).toHaveBeenCalled()
  expect(changed).toHaveBeenCalledTimes(4)
})
