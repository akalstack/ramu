// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SelectionGlide } from '../src/components/selection-glide'
import { keptView } from '../src/lib/keptView'
import { pickThen, useChosen } from '../src/lib/selection'

const state = vi.hoisted(() => ({ reduced: false }))
vi.mock('../src/workspace/panelMotion', () => ({ reducedMotion: () => state.reduced }))

/** Where the sidebar's rows are: two places over a thread's taller row. */
const ROWS = { pulls: [80, 28], issues: [108, 28], thread: [400, 44] } as Record<string, [number, number]>
const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({
  cancel: vi.fn(),
  addEventListener: vi.fn(),
}))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  state.reduced = false
  animate.mockClear()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  Object.assign(Element.prototype, { animate })
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m41 = 0
      m42 = 0
    },
  )
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('[data-slot="scroll-area-viewport"]')) return new DOMRect(0, 0, 240, 600)
    const [top, height] = ROWS[this.closest('[data-row]')?.getAttribute('data-row') ?? ''] ?? [0, 0]
    return new DOMRect(8, top, 224, height)
  })
})
afterEach(() => {
  cleanup()
  vi.runAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-keyboard-action')
})

function Row({ name, active, group }: { name: string; active: boolean; group: string }) {
  const chosen = useChosen(group, name, active)
  return createElement('div', { 'data-row': name }, chosen && createElement(SelectionGlide, { group }))
}
const sidebar = (group: string, active: string) =>
  createElement(
    'div',
    { 'data-slot': 'scroll-area-viewport' },
    Object.keys(ROWS).map((name) => createElement(Row, { key: name, name, active: name === active, group })),
  )
const lit = () =>
  [...document.querySelectorAll('[data-selection-glide]')].map((fill) =>
    fill.closest('[data-row]')?.getAttribute('data-row'),
  )
const from = () => animate.mock.calls.at(-1)?.[0][0]?.transform

it('glides between places, and to and from a taller thread row', () => {
  const view = render(sidebar('a', 'pulls'))
  expect(animate).not.toHaveBeenCalled()
  view.rerender(sidebar('a', 'issues'))
  expect(from()).toBe('translate(0px, -28px)')
  view.rerender(sidebar('a', 'thread'))
  expect(from()).toBe(`translate(0px, -292px) scaleY(${28 / 44})`)
  view.rerender(sidebar('a', 'pulls'))
  expect(from()).toBe(`translate(0px, 320px) scaleY(${44 / 28})`)
  expect(animate).toHaveBeenCalledTimes(3)
})

it('shows in place when the last one was scrolled out of sight or folded away', () => {
  const at = ROWS.thread!
  const view = render(sidebar('b', 'thread'))
  ROWS.thread = [900, 44]
  view.rerender(sidebar('b', 'pulls'))
  ROWS.thread = [0, 0]
  view.rerender(sidebar('b', 'thread'))
  animate.mockClear()
  view.rerender(sidebar('b', 'issues'))
  expect(lit()).toEqual(['issues'])
  expect(animate).not.toHaveBeenCalled()
  ROWS.thread = at
})

it.each(['a key press', 'Reduce Motion'])('moves at once with %s', (cause) => {
  const view = render(sidebar(cause, 'pulls'))
  if (cause === 'Reduce Motion') state.reduced = true
  else document.documentElement.setAttribute('data-keyboard-action', '')
  view.rerender(sidebar(cause, 'issues'))
  expect(lit()).toEqual(['issues'])
  expect(animate).not.toHaveBeenCalled()
})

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

it('gives the highlight back when what was picked never opens', () => {
  render(sidebar('e', 'pulls'))
  act(() => pickThen('e', 'issues', () => {}))
  act(() => void vi.advanceTimersByTime(2000))
  expect(lit()).toEqual(['pulls'])
})

it('swaps whole views without moving them', () => {
  for (const view of [keptView(true), keptView(false)])
    for (const property of ['transform', 'translate', 'opacity', 'transition', 'animation'])
      expect(view).not.toHaveProperty(property)
  expect(keptView(false)).toMatchObject({ contentVisibility: 'hidden' })
})
