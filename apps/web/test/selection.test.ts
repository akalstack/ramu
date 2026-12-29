// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { keptView } from '../src/lib/keptView'
import { pickThen, useChosen } from '../src/lib/selection'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})
afterEach(() => {
  cleanup()
  vi.runAllTimers()
  vi.useRealTimers()
})

const drawn: string[] = []
function Row({ name, active, group }: { name: string; active: boolean; group: string }) {
  drawn.push(name)
  const chosen = useChosen(group, name, active)
  return createElement('div', { 'data-row': name }, chosen && createElement('mark'))
}
const sidebar = (group: string, active: string) =>
  createElement(
    'div',
    null,
    ['pulls', 'issues', 'thread'].map((name) =>
      createElement(Row, { key: name, name, active: name === active, group }),
    ),
  )
const lit = () => [...document.querySelectorAll('mark')].map((fill) => fill.parentElement?.getAttribute('data-row'))

it('lights the pick before opening it, and a second pick takes its place', () => {
  const view = render(sidebar('d', 'pulls'))
  const first = vi.fn()
  const second = vi.fn(() => view.rerender(sidebar('d', 'thread')))
  act(() => pickThen('d', 'issues', first))
  expect(lit()).toEqual(['issues'])
  expect(first).not.toHaveBeenCalled()
  act(() => pickThen('d', 'thread', second))
  expect(lit()).toEqual(['thread'])
  act(() => void vi.advanceTimersByTime(50))
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledOnce()
  expect(lit()).toEqual(['thread'])
})

it('draws only the row left and the row picked', () => {
  render(sidebar('f', 'pulls'))
  drawn.length = 0
  act(() => pickThen('f', 'issues', () => {}))
  expect(drawn.toSorted()).toEqual(['issues', 'pulls'])
  act(() => void vi.advanceTimersByTime(2000))
  expect(drawn).not.toContain('thread')
})

it('gives the highlight back when what was picked never opens', () => {
  render(sidebar('e', 'pulls'))
  act(() => pickThen('e', 'issues', () => {}))
  act(() => void vi.advanceTimersByTime(2000))
  expect(lit()).toEqual(['pulls'])
})

it('swaps whole views without moving them', () => {
  for (const view of [keptView(true), keptView(false)])
    for (const property of ['transform', 'translate', 'opacity', 'transition', 'animation'])
      expect(view.style).not.toHaveProperty(property)
  expect(keptView(false).style).toMatchObject({ contentVisibility: 'hidden' })
})
