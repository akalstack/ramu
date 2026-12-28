// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { axisOf, BAR_IDLE_MS, installFloatingScrollbars, showFrameScrollbar } from '../src/lib/floatingScrollbars'
import { thumbGeometry } from '../src/lib/scrollThumb'

/** What the pointer is over; jsdom lays nothing out. */
let under: Element | null = null

function sized<T extends HTMLElement>(el: T, client = 600, content = 3000): T {
  el.style.overflowY = 'auto'
  for (const [name, value] of Object.entries({
    clientHeight: client,
    scrollHeight: content,
    clientWidth: 400,
    scrollWidth: 400,
  }))
    Object.defineProperty(el, name, { configurable: true, value })
  el.getBoundingClientRect = () => new DOMRect(0, 0, 400, client)
  return el
}
const add = (html: string) => {
  document.body.insertAdjacentHTML('beforeend', html)
  return document.body.lastElementChild as HTMLElement
}
let x = 0
const pointer = (type: string, target: Element, at = ++x) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: at, clientY: 5 }))
const move = (target: Element) => {
  under = target
  pointer('pointermove', target)
  vi.advanceTimersByTime(20)
}
const scroll = (el: Element) => {
  el.dispatchEvent(new Event('scroll'))
  vi.advanceTimersByTime(20)
}
const thumb = () => document.querySelector<HTMLElement>('.floating-scrollbar[data-axis="y"]')!
const shown = () => thumb().hasAttribute('data-visible')

beforeAll(() => {
  vi.useFakeTimers()
  document.elementFromPoint = () => under
  document.elementsFromPoint = () => (under ? [under] : [])
  installFloatingScrollbars()
})
beforeEach(() => vi.advanceTimersByTime(5000))
afterEach(() => {
  under = null
  window.dispatchEvent(new Event('blur'))
  vi.advanceTimersByTime(5000)
  delete document.documentElement.dataset.scrollbars
  document.body.replaceChildren()
})

it('ends the track of a conversation above its message box, however tall the box is', () => {
  const el = sized(add('<div></div>'))
  const end = () => {
    const axis = axisOf(el, 'y')
    const { size, offset } = thumbGeometry({ ...axis, scroll: 2400 })!
    return { start: axis.clientSize - axis.trackSize, thumbEnd: size + offset, track: axis.trackSize }
  }
  expect(axisOf(el, 'y').trackSize).toBe(596)
  for (const box of [96, 320]) {
    el.style.setProperty('--scrollbar-foot', `${box}px`)
    expect(end()).toMatchObject({ track: 596 - box, thumbEnd: 596 - box })
  }
  // Under the title bar, then under the find bar.
  el.style.setProperty('--scrollbar-head', '44px')
  expect(axisOf(el, 'y').trackSize).toBe(596 - 320 - 44)
  expect(thumbGeometry(axisOf(el, 'y'))!.offset).toBe(0)
})

it('shows a bar while the pointer moves over its container and hides it once the pointer rests there', () => {
  const el = sized(add('<div></div>'))
  move(el)
  expect(shown()).toBe(true)
  vi.advanceTimersByTime(BAR_IDLE_MS - 100)
  expect(shown()).toBe(true)
  vi.advanceTimersByTime(200)
  expect(shown()).toBe(false)
  // The same place reported again, as when content moves under the pointer, is no movement.
  pointer('pointermove', el, x)
  vi.advanceTimersByTime(50)
  expect(shown()).toBe(false)
  move(el)
  expect(shown()).toBe(true)
})

it('keeps the bar while the pointer is on it or drags it', () => {
  const el = sized(add('<div></div>'))
  move(el)
  move(thumb())
  vi.advanceTimersByTime(BAR_IDLE_MS * 3)
  expect(shown()).toBe(true)
  move(document.body)
  vi.advanceTimersByTime(BAR_IDLE_MS + 300)
  expect(shown()).toBe(false)
})

it('drags the thumb along the track that ends above the message box', () => {
  const el = sized(add('<div></div>'))
  el.style.setProperty('--scrollbar-foot', '196px')
  const scrollTo = vi.fn()
  el.scrollTo = scrollTo
  thumb().setPointerCapture = () => {}
  const drag = (type: string, y: number) =>
    thumb().dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: ++x, clientY: y }))
  move(el)
  under = thumb()
  drag('pointerdown', 10)
  // The track is 400px, the thumb 80px: its whole way down is the end of the conversation.
  drag('pointermove', 330)
  vi.advanceTimersByTime(20)
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 2400, behavior: 'instant' })
  vi.advanceTimersByTime(BAR_IDLE_MS * 2)
  expect(shown()).toBe(true)
  drag('pointerup', 330)
  move(document.body)
  vi.advanceTimersByTime(BAR_IDLE_MS + 300)
  expect(shown()).toBe(false)
})

it('shows for the wheel and the scroll keys, not for an agent that writes or a person who types', () => {
  const el = sized(add('<div><textarea></textarea></div>'))
  const box = el.querySelector('textarea')!
  const key = (target: Element, name: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
  scroll(el)
  expect(shown()).toBe(false)
  key(box, 'a')
  key(box, ' ')
  scroll(el)
  expect(shown()).toBe(false)
  // Resting over the conversation while it follows new output.
  move(el)
  vi.advanceTimersByTime(BAR_IDLE_MS + 100)
  scroll(el)
  expect(shown()).toBe(false)
  key(document.body, 'PageDown')
  scroll(el)
  expect(shown()).toBe(true)
  vi.advanceTimersByTime(BAR_IDLE_MS + 300)
  el.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
  scroll(el)
  expect(shown()).toBe(true)
  vi.advanceTimersByTime(BAR_IDLE_MS + 100)
  expect(shown()).toBe(false)
})

it('tells a scroll area, an editor and a terminal to show the bars they draw themselves', () => {
  const area = add(
    '<div><div data-slot="scroll-area-viewport"><input></div><div data-slot="scroll-area-scrollbar"></div></div>',
  )
  const viewport = sized(area.firstElementChild as HTMLElement)
  const bar = area.lastElementChild!
  const marked = (el: Element) => el.hasAttribute('data-bars')
  viewport.querySelector('input')!.focus()
  vi.advanceTimersByTime(50)
  expect(marked(area)).toBe(false)
  move(viewport)
  expect([marked(area), shown()]).toEqual([true, false])
  vi.advanceTimersByTime(BAR_IDLE_MS + 100)
  expect(marked(area)).toBe(false)
  move(bar)
  vi.advanceTimersByTime(BAR_IDLE_MS * 3)
  expect(marked(area)).toBe(true)
  pointer('pointerdown', bar)
  move(document.body)
  vi.advanceTimersByTime(BAR_IDLE_MS * 3)
  expect(marked(area)).toBe(true)
  pointer('pointerup', document.body)
  vi.advanceTimersByTime(BAR_IDLE_MS + 300)
  expect(marked(area)).toBe(false)

  const editor = add('<div class="monaco-editor"><p></p></div>')
  move(editor.firstElementChild!)
  expect(marked(editor)).toBe(true)
  vi.advanceTimersByTime(BAR_IDLE_MS + 100)
  expect(marked(editor)).toBe(false)
  editor.firstElementChild!.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
  vi.advanceTimersByTime(50)
  expect(marked(editor)).toBe(true)
})

it('leaves the bar on over a container when the system always shows scroll bars', () => {
  document.documentElement.dataset.scrollbars = 'always'
  const el = sized(add('<div></div>'))
  move(el)
  vi.advanceTimersByTime(BAR_IDLE_MS * 3)
  expect(shown()).toBe(true)
})

it("hides the bar of a Word file's page the same way", () => {
  const page = document.implementation.createHTMLDocument()
  const on = () => page.documentElement.hasAttribute('data-bars')
  Object.defineProperty(page.documentElement, 'clientWidth', { value: 400 })
  Object.defineProperty(page.documentElement, 'clientHeight', { value: 600 })
  const stop = showFrameScrollbar(page)
  expect(on()).toBe(false)
  pointer('pointermove', page.body, 10)
  expect(on()).toBe(true)
  vi.advanceTimersByTime(BAR_IDLE_MS + 10)
  expect(on()).toBe(false)
  pointer('pointermove', page.body, 405)
  vi.advanceTimersByTime(BAR_IDLE_MS * 3)
  expect(on()).toBe(true)
  pointer('pointermove', page.body, 20)
  vi.advanceTimersByTime(BAR_IDLE_MS + 10)
  expect(on()).toBe(false)
  stop()
})
