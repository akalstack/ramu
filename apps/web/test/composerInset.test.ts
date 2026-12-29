// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { axisOf } from '../src/lib/floatingScrollbars'
import { clearView } from '../src/lib/clearView'
import { revealFound } from '../src/lib/revealFound'
import { composerInset, nextPillRoom } from '../src/views/agent/lib/composerInset'
import { TRANSCRIPT_END_SPACE_CLASS } from '../src/views/agent/components/ScrollToLatestButton'
import { COMPOSER_DOCK_CLASS, PANEL_TRANSCRIPT_CLASS, TRANSCRIPT_VIEWPORT_CLASS } from '../src/views/agent/styles'

const list = vi.hoisted(() => ({ ready: () => {} }))
vi.mock('../src/i18n', () => ({ useLanguage: () => {}, t: (text: string) => text }))
// The list's place in the page only: a scroller with its rows and the space after them.
vi.mock('@legendapp/list/react', () => ({
  LegendList: ({
    ref,
    onReady,
    ListFooterComponent,
  }: {
    ref: Ref<unknown>
    onReady: () => void
    ListFooterComponent: ReactNode
  }) => {
    list.ready = onReady
    const scroller = useRef<HTMLDivElement>(null)
    useImperativeHandle(ref, () => ({
      getScrollableNode: () => scroller.current,
      getState: () => ({ listen: () => () => {}, isFollowingEnd: true }),
      scrollToEnd: () => {},
    }))
    return createElement('div', { ref: scroller, 'data-scroller': '' }, ListFooterComponent)
  },
}))

const observers = new Map<Element, ResizeObserverCallback>()
/** Sets an element's height and tells what watches it, as the browser does after layout. */
const resize = (element: Element, height: number) => {
  Object.defineProperty(element, 'offsetHeight', { configurable: true, value: height })
  observers.get(element)?.([], {} as ResizeObserver)
}
const sized = (element: Element, sizes: Record<string, number>) => {
  for (const [name, value] of Object.entries(sizes))
    Object.defineProperty(element, name, { configurable: true, value, writable: true })
}
const box = (element: Element, top: number, bottom: number) => {
  element.getBoundingClientRect = () =>
    ({ top, bottom, left: 0, right: 800, width: 800, height: bottom - top }) as DOMRect
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly watched: Element[] = []
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(element: Element) {
        this.watched.push(element)
        observers.set(element, this.callback)
      }
      unobserve(element: Element) {
        observers.delete(element)
      }
      disconnect() {
        for (const element of this.watched) observers.delete(element)
      }
    },
  )
})
afterEach(() => {
  // Unmounted, so no timer of the transcript's runs once the file's DOM is gone.
  cleanup()
  vi.unstubAllGlobals()
  observers.clear()
  document.body.replaceChildren()
})

it('keeps the room for the message box equal to its height as it grows and shrinks', () => {
  const column = document.createElement('div')
  const dock = document.createElement('div')
  column.append(dock)
  sized(dock, { offsetHeight: 100 })
  const detach = composerInset(dock)
  const inset = () => column.style.getPropertyValue('--composer-inset')
  // There before anything is painted.
  expect(inset()).toBe('100px')
  // More lines, attachments, a queue or a question card.
  resize(dock, 443)
  expect(inset()).toBe('443px')
  resize(dock, 132)
  expect(inset()).toBe('132px')
  // Hidden behind another thread it measures nothing, and the room stays for when it shows again.
  resize(dock, 0)
  expect(inset()).toBe('132px')
  detach?.()
  expect(inset()).toBe('')
  expect(observers.has(dock)).toBe(false)
})

it('keeps room after the last row for the Next pill only while it floats there', () => {
  const column = document.createElement('div')
  column.innerHTML = '<div class="composer-dock"><div><button></button></div></div>'
  const room = () => column.style.getPropertyValue('--next-pill-room')
  const away = nextPillRoom(column.querySelector('button'))
  expect(room()).toBe('28px')
  expect(TRANSCRIPT_END_SPACE_CLASS).toContain('var(--next-pill-room,0px)')
  away?.()
  expect(room()).toBe('')
})

it('reads that one length for the fade and the scroll padding of a conversation, and lets presses through beside the box', () => {
  expect(TRANSCRIPT_VIEWPORT_CLASS).toContain('scroll-pb-[calc(var(--composer-inset,_0px)_+_16px)]')
  expect(TRANSCRIPT_VIEWPORT_CLASS).toMatch(/--scroll-fade-mask:[^\]]*var\(--composer-inset/)
  // A sub-agent's conversation has no message box over it.
  expect(PANEL_TRANSCRIPT_CLASS).not.toContain('--composer-inset')
  const dock = COMPOSER_DOCK_CLASS.split(/\s+/)
  // Clear of the pane's edges, where the scrollbar runs.
  expect(dock).toEqual(expect.arrayContaining(['absolute', 'bottom-0', 'left-[calc(10px+var(--chat-room-edge,0px))]']))
  expect(dock).toContain('pointer-events-none')
  expect(dock).toContain('[&>*]:pointer-events-auto')
})

it('keeps the last line above a growing box while following, and leaves what is being read alone', async () => {
  const { TranscriptList } = await import('../src/views/agent/components/TranscriptList')
  const { container } = render(
    createElement(TranscriptList, {
      rows: [{ key: 'turn:1', render: () => null }],
      header: null,
      initial: undefined,
      everything: false,
      pinned: null,
      working: false,
    }),
  )
  const scroller = container.querySelector('[data-scroller]')!
  const space = scroller.firstElementChild!
  const shown = (content: number, below: number) => {
    sized(scroller, { clientHeight: 800, scrollHeight: content + below })
    act(() => resize(space, below))
  }
  shown(5000, 116)
  // Until the list has landed where it opens, it places itself.
  expect(scroller.scrollTop).toBe(0)
  act(() => list.ready())
  shown(5000, 246)
  expect(scroller.scrollTop).toBe(5000 + 246 - 800)
  shown(5000, 116)
  expect(scroller.scrollTop).toBe(5000 + 116 - 800)
  // The reader moves up: a box growing under them moves nothing.
  // In act(), so the render it asks for is done here rather than queued past the file's DOM.
  act(() => void scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -400 })))
  scroller.scrollTop = 3000
  shown(5000, 246)
  expect(scroller.scrollTop).toBe(3000)
})

it('is at the end again when it comes back into sight, having stood in a taller place meanwhile', async () => {
  const { TranscriptList } = await import('../src/views/agent/components/TranscriptList')
  const { PANE_MOVED, PaneShown } = await import('../src/workspace/paneShown')
  const rows = [{ key: 'turn:1', render: () => null }]
  const drawn = (shown: boolean) =>
    createElement(
      PaneShown.Provider,
      { value: shown },
      createElement(TranscriptList, {
        rows,
        header: null,
        initial: undefined,
        everything: false,
        pinned: null,
        working: false,
      }),
    )
  const { container, rerender } = render(drawn(true))
  const scroller = container.querySelector('[data-scroller]')!
  act(() => list.ready())
  const frame = () => act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))))
  const back = async (scrollTop: number) => {
    sized(scroller, { clientHeight: 827, scrollHeight: 7417, scrollTop })
    rerender(drawn(false))
    rerender(drawn(true))
    await frame()
    return scroller.scrollTop
  }
  // 45 pixels lower beside the project than full size, and never told of a resize.
  expect(await back(6545)).toBe(6590)
  // Shown first, and only then moved to its lower place.
  sized(scroller, { scrollTop: 6545 })
  window.dispatchEvent(new CustomEvent(PANE_MOVED, { detail: document.createElement('div') }))
  expect(scroller.scrollTop).toBe(6545)
  window.dispatchEvent(new CustomEvent(PANE_MOVED, { detail: container }))
  expect(scroller.scrollTop).toBe(6590)
  // The reader is further up, and stays there.
  act(() => void scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -400 })))
  expect(await back(3000)).toBe(3000)
})

it('counts what a scroller shows as the part nothing floats over', () => {
  const scroller = document.createElement('div')
  scroller.style.scrollPaddingTop = '40px'
  scroller.style.scrollPaddingBottom = '230px'
  document.body.append(scroller)
  box(scroller, 0, 860)
  expect(clearView(scroller)).toEqual({ top: 40, bottom: 630, left: 0, right: 800 })
  // The bar starts under the title bar and runs to the bottom beside the message box.
  sized(scroller, { clientHeight: 860, scrollHeight: 5000, scrollTop: 0 })
  expect(axisOf(scroller, 'y').trackSize).toBe(860 - 40 - 4)
})

it('brings a found message out from behind the message box', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const scroller = document.createElement('div')
  scroller.style.scrollPaddingBottom = '230px'
  const target = document.createElement('p')
  scroller.append(target)
  document.body.append(scroller)
  box(scroller, 0, 860)
  target.scrollIntoView = vi.fn()
  const light = vi.fn()
  // In the scroller's box, but under the message box.
  box(target, 700, 730)
  revealFound(target, scroller, light)
  expect(target.scrollIntoView).toHaveBeenLastCalledWith({ block: 'center', behavior: 'smooth' })
  expect(light).not.toHaveBeenCalled()
  scroller.dispatchEvent(new Event('scrollend'))
  expect(light).toHaveBeenCalledOnce()
  // Clear of it: lit at once.
  box(target, 300, 330)
  revealFound(target, scroller, light)
  expect(light).toHaveBeenCalledTimes(2)
})
