// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FadeText, slideDuration } from '../src/FadeText'

it('slides every title at one pace, however much of it is hidden', () => {
  const pace = (overflow: number) => overflow / slideDuration(overflow)
  expect(pace(12)).toBeCloseTo(pace(90))
  expect(pace(90)).toBeCloseTo(pace(600))
  expect(slideDuration(600)).toBe(10 * slideDuration(60))
  expect(slideDuration(0)).toBe(0)
})

type Slide = { from: string; to: string; duration: number; currentTime: number; onfinish: (() => void) | null }
let slides: Slide[], textWidth: number, boxWidth: number, resized: () => void, reduced: boolean

beforeEach(() => {
  vi.useFakeTimers()
  slides = []
  textWidth = 300
  boxWidth = 200
  reduced = false
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => textWidth)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => boxWidth)
  Element.prototype.animate = function (frames, options) {
    const [from, to] = (frames as Keyframe[]).map((frame) => String(frame.transform))
    const slide = {
      from: from!,
      to: to!,
      duration: (options as KeyframeAnimationOptions).duration as number,
      currentTime: 0,
      onfinish: null,
      cancel() {},
    }
    slides.push(slide)
    return slide as unknown as Animation
  }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const draw = async () => {
  const { container } = render(
    createElement(
      'div',
      { className: 'task-row' },
      createElement(FadeText, { text: 'A long title' }),
      createElement('button'),
    ),
  )
  // The first fades of a list show together, still before it is painted.
  await Promise.resolve()
  const box = container.querySelector('.fade-text')!
  return {
    row: container.querySelector('.task-row')!,
    button: container.querySelector('button')!,
    line: box.firstElementChild as HTMLElement,
    fades: () => ['left', 'right'].filter((side) => box.hasAttribute(`data-fade-${side}`)),
  }
}
const resize = (width: number) => {
  boxWidth = width
  act(() => resized())
}
const wait = () => act(() => vi.advanceTimersByTime(400))

it('fades both edges while the title moves, and the right one goes only at its real end', async () => {
  const { row, fades } = await draw()
  expect(fades()).toEqual(['right'])
  fireEvent.mouseEnter(row)
  expect(fades()).toEqual(['right'])
  wait()
  expect(fades()).toEqual(['left', 'right'])
  slides[0]!.onfinish!()
  expect(fades()).toEqual(['left'])
  fireEvent.mouseLeave(row)
  expect(fades()).toEqual(['right'])
})

it('goes on from where it is to the new end when the box narrows in the middle of a slide', async () => {
  const { row, line, fades } = await draw()
  fireEvent.mouseEnter(row)
  wait()
  slides[0]!.currentTime = slideDuration(40)
  resize(150)
  expect(fades()).toEqual(['left', 'right'])
  expect(slides[1]).toMatchObject({ from: 'translateX(-40px)', to: 'translateX(-150px)' })
  expect(slides[1]!.duration).toBeCloseTo(slideDuration(110))
  slides[1]!.onfinish!()
  expect(fades()).toEqual(['left'])
  expect(line.style.transform).toBe('translateX(-150px)')
  // A report of the same size starts nothing.
  resize(150)
  expect(slides).toHaveLength(2)
})

it('moves a title that fits until the row shows its buttons', async () => {
  textWidth = 190
  const { row, fades } = await draw()
  expect(fades()).toEqual([])
  fireEvent.mouseEnter(row)
  wait()
  expect(slides).toHaveLength(0)
  resize(150)
  expect(slides).toMatchObject([{ to: 'translateX(-40px)' }])
  expect(fades()).toEqual(['left', 'right'])
})

it('keeps the title in place while keyboard focus moves within the row', async () => {
  const { row, button, fades } = await draw()
  fireEvent.focusIn(row)
  wait()
  fireEvent.focusOut(row, { relatedTarget: button })
  fireEvent.focusIn(button)
  wait()
  expect(slides).toHaveLength(1)
  fireEvent.focusOut(button, { relatedTarget: document.body })
  expect(fades()).toEqual(['right'])
})

it('shows the end at once with Reduce Motion, and follows a resize', async () => {
  reduced = true
  const { row, line, fades } = await draw()
  fireEvent.mouseEnter(row)
  expect(line.style.transform).toBe('translateX(-100px)')
  expect(fades()).toEqual(['left'])
  resize(150)
  expect(line.style.transform).toBe('translateX(-150px)')
  expect(slides).toHaveLength(0)
})
