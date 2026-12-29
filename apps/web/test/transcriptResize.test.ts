// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { LegendList } from '@legendapp/list/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The transcript's list itself, on a page that lays out by hand. A frame the browser paints holds whatever has
// happened by the time its ResizeObserver callbacks and their microtasks are done; animation frames asked for in
// them run only for the frame after. So each check below runs without any animation frame.

const VIEW = 600
const heights = new Map<string, number>()
const observers = new Map<Element, ResizeObserverCallback>()
/** The page is in a tab that is not shown (`display: none`), where everything measures nothing. */
let hidden = false
const heightOf = (element: Element) => {
  const row = element.matches('[data-row]') ? element : element.querySelector(':scope > [data-row]')
  return row ? heights.get(row.getAttribute('data-row')!)! : VIEW
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'performance', 'Date'],
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(element: Element) {
        observers.set(element, this.callback)
      }
      unobserve(element: Element) {
        observers.delete(element)
      }
      disconnect() {}
    },
  )
  // jsdom lays nothing out: the list ignores a scroll of content that has no size.
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const height = hidden ? 0 : heightOf(this)
    if (hidden) return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height } as DOMRect
    return { x: 0, y: 0, top: 0, left: 0, right: 800, bottom: height, width: 800, height } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  hidden = false
  observers.clear()
  heights.clear()
})

const list = (keys: string[]) =>
  createElement(LegendList<string>, {
    data: keys,
    keyExtractor: (key) => key,
    renderItem: ({ item }) => createElement('div', { 'data-row': item }, item),
    estimatedItemSize: 100,
    maintainVisibleContentPosition: { data: true, size: true },
  })

/** Lets mounting, measuring and every scheduled frame finish. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(2000))

/** What the browser does once a row has its new height, up to the paint: tells the observer, then runs microtasks. */
async function painted(key: string, height: number) {
  heights.set(key, height)
  const container = document.querySelector(`[data-row="${key}"]`)!.parentElement!
  await act(async () => {
    const entry = {
      target: container,
      borderBoxSize: [{ blockSize: height, inlineSize: 800 }],
      contentRect: { top: 0, left: 0, width: 800, height },
    } as unknown as ResizeObserverEntry
    observers.get(container)!([entry], {} as ResizeObserver)
  })
}

/** The space between each row and the next: below zero one is drawn over the other. */
function gaps(keys: string[]) {
  const top = (key: string) => parseFloat(document.querySelector(`[data-row="${key}"]`)!.parentElement!.style.top)
  return keys.slice(1).map((key, index) => top(key) - top(keys[index]!) - heights.get(keys[index]!)!)
}

for (const [name, change] of [
  // Once the reader has scrolled, the list lets a shrunk row wait a frame unless told its size is being painted.
  ['after the reader scrolled', 'scroll'],
  // Rows added, as a turn that is running adds them: the list then holds its place for a while.
  ['just after a row was added', 'add'],
] as const)
  it(`places the rows below in the painted frame as a row opens and closes, ${name}`, async () => {
    const keys = ['a', 'b', 'c']
    for (const key of [...keys, 'd']) heights.set(key, 100)
    const view = render(list([...keys]))
    await settle()
    if (change === 'add') {
      keys.push('d')
      view.rerender(list([...keys]))
      await act(async () => {})
      await act(() => vi.advanceTimersByTimeAsync(100))
    } else {
      const scroller = view.container.firstElementChild!
      scroller.scrollTop = 40
      await act(async () => {
        scroller.dispatchEvent(new Event('scroll'))
      })
      await settle()
    }
    expect(gaps(keys)).toEqual(keys.slice(1).map(() => 0))

    await painted('b', 340)
    expect(gaps(keys)).toEqual(keys.slice(1).map(() => 0))

    await painted('b', 100)
    expect(gaps(keys)).toEqual(keys.slice(1).map(() => 0))
  })

it('leaves a hidden list’s rows as they were when its messages change, instead of measuring them as nothing', async () => {
  const keys = Array.from({ length: 400 }, (_, index) => `row ${index}`)
  const more = Array.from({ length: 200 }, (_, index) => `later ${index}`)
  for (const key of [...keys, ...more]) heights.set(key, 100)
  const view = render(list(keys))
  await settle()
  const drawn = document.querySelectorAll('[data-row]').length
  hidden = true
  Element.prototype.scrollBy ??= () => {}
  // Each row of no height made room for more rows, drawn in the same commit, until React gave up on the window.
  view.rerender(list([...more, ...keys]))
  await settle()
  expect(document.querySelectorAll('[data-row]').length).toBeLessThan(drawn * 3)
})
