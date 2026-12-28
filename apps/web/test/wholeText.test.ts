// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TitleTooltips } from '../src/TitleTooltips'
import { MiddleCut } from '../src/components/middle-cut'
import { HOVER_OPEN_DELAY_MS } from '../src/lib/hoverIntent'
import { reachCutText } from '../src/lib/titleTip'

/** Gives an element the size a laid-out page would: 100px of room for `text` pixels of words. */
const size = (element: Element, text: number) => {
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: text })
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: 100 })
}
const LONG = '/Users/me/projects/a-repository-with-a-long-name/packages/shared/src/locales'
const line = (props: object = {}, text = LONG) =>
  createElement(
    'span',
    { className: 'truncate', style: { textOverflow: 'ellipsis' }, 'data-testid': 'line', ...props },
    text,
  )
const show = (...children: Parameters<typeof createElement>[2][]) =>
  render(createElement('div', {}, createElement(TitleTooltips), ...children))
const tip = () => document.querySelector('[data-slot="tooltip-content"]')
const rest = (element: Element, ms = HOVER_OPEN_DELAY_MS) => {
  fireEvent.mouseOver(element)
  act(() => void vi.advanceTimersByTime(ms))
}

beforeEach(() => {
  vi.useFakeTimers()
  document.elementFromPoint = () => null
  // jsdom draws nothing, so it has no text as seen on screen.
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent
    },
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('shows cut text whole without a title, and nothing once it fits', () => {
  show(line())
  const text = screen.getByTestId('line')
  size(text, 300)
  rest(text)
  expect(tip()?.textContent).toBe(LONG)
  expect(tip()?.hasAttribute('data-whole-text')).toBe(true)
  fireEvent.mouseOver(document.body)
  act(() => void vi.advanceTimersByTime(1000))
  expect(tip()).toBeNull()
  size(text, 100)
  rest(text)
  expect(tip()).toBeNull()
})

it('leaves a titled line its own tip, which the pointer does not go into', () => {
  show(line({ title: `pnpm test\nPaused because the processor was busy, at 97%.` }))
  const text = screen.getByTestId('line')
  size(text, 100)
  rest(text)
  expect(tip()?.textContent).toContain('at 97%')
  expect(tip()?.hasAttribute('data-whole-text')).toBe(false)
})

it('stays while the pointer is in it, so its words can be selected and copied', () => {
  const outside = vi.fn()
  document.addEventListener('pointerdown', outside, true)
  show(line())
  const text = screen.getByTestId('line')
  size(text, 300)
  rest(text)
  fireEvent.mouseOver(document.body)
  fireEvent.mouseOver(tip()!)
  act(() => void vi.advanceTimersByTime(1000))
  expect(tip()).not.toBeNull()
  fireEvent.pointerDown(tip()!)
  fireEvent.mouseDown(tip()!)
  fireEvent.keyDown(document.body, { key: 'c', metaKey: true })
  expect(tip()).not.toBeNull()
  // A dialog under it never takes the press for one outside itself.
  expect(outside).not.toHaveBeenCalled()
  document.removeEventListener('pointerdown', outside, true)
})

it('leaves text a click opens alone', () => {
  show(createElement('button', { type: 'button' }, line()))
  const text = screen.getByTestId('line')
  size(text, 300)
  rest(text)
  expect(tip()).toBeNull()
})

it('lets Tab stop at cut text only, shows it on focus, and Escape closes just that', () => {
  const under = vi.fn()
  show(line(), createElement('span', { className: 'truncate', 'data-testid': 'fits' }, 'main'))
  const text = screen.getByTestId('line')
  size(text, 300)
  size(screen.getByTestId('fits'), 50)
  fireEvent.keyDown(document.body, { key: 'Tab' })
  expect(text.tabIndex).toBe(0)
  expect(screen.getByTestId('fits').hasAttribute('tabindex')).toBe(false)
  vi.spyOn(text, 'matches').mockImplementation((selector: string) => selector === ':focus-visible')
  act(() => text.focus())
  act(() => void vi.advanceTimersByTime(1))
  expect(tip()?.textContent).toBe(LONG)
  document.addEventListener('keydown', under)
  fireEvent.keyDown(text, { key: 'Escape' })
  document.removeEventListener('keydown', under)
  expect(tip()).toBeNull()
  expect(under).not.toHaveBeenCalled()
  // Wide enough again after a resize: it is no longer a stop.
  size(text, 100)
  reachCutText(document)
  expect(text.hasAttribute('tabindex')).toBe(false)
})

it('shows a name cut in the middle as the whole name', () => {
  const name = 'feature/a-long-branch-name-that-ends-differently'
  show(createElement(MiddleCut, { text: name }))
  const head = document.querySelector<HTMLElement>('.truncate')!
  head.style.textOverflow = 'ellipsis'
  size(head, 300)
  rest(head)
  expect(tip()?.textContent).toBe(name)
  fireEvent.keyDown(document.body, { key: 'Tab' })
  expect(document.querySelector('[data-cut-words]')?.getAttribute('tabindex')).toBe('0')
})
