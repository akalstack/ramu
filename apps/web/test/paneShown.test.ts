// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PaneShown } from '../src/workspace/paneShown'
import { useElapsed } from '../src/views/agent/hooks/useElapsed'

beforeEach(() => vi.useFakeTimers({ now: 100_000 }))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('a clock in a hidden pane stands still, and is right again at once when the pane is shown', () => {
  let draws = 0
  const Clock = () => {
    draws++
    return createElement('p', null, String(useElapsed(100_000, true)))
  }
  const clock = createElement(Clock)
  const pane = (shown: boolean) => createElement(PaneShown, { value: shown }, clock)
  const { container, rerender } = render(pane(true))
  act(() => vi.advanceTimersByTime(3000))
  expect(container.textContent).toBe('3000')
  rerender(pane(false))
  const hidden = draws
  act(() => vi.advanceTimersByTime(60_000))
  expect(draws).toBe(hidden)
  rerender(pane(true))
  expect(container.textContent).toBe('63000')
})
