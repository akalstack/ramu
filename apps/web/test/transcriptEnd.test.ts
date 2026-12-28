// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { createElement, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** What the transcript last asked of its list and of the way back to the end. */
const shown = vi.hoisted(() => ({ following: false, away: [] as boolean[], kept: [] as string[], toEnd: 0 }))
vi.mock('../src/i18n', () => ({ useLanguage: () => {}, t: (text: string) => text }))
vi.mock('../src/workspace/panelMotion', () => ({ reducedMotion: () => false, scrollMotion: () => 'auto' }))
vi.mock('../src/views/agent/components/ScrollToLatestButton', () => ({
  TRANSCRIPT_END_SPACE_CLASS: '',
  ScrollToLatestButton: ({ active }: { active: boolean }) => {
    shown.away.push(active)
    return null
  },
}))
// The list's place in the page only: a scroller with its rows.
vi.mock('@legendapp/list/react', () => ({
  LegendList: ({
    ref,
    data,
    renderItem,
    onReady,
    maintainScrollAtEnd,
    alwaysRender,
  }: {
    ref: Ref<unknown>
    data: unknown[]
    renderItem: (info: { item: unknown; index: number }) => ReactNode
    onReady: () => void
    maintainScrollAtEnd: unknown
    alwaysRender: { keys?: string[] }
  }) => {
    shown.following = !!maintainScrollAtEnd
    shown.kept = alwaysRender.keys ?? []
    const scroller = useRef<HTMLDivElement>(null)
    useImperativeHandle(ref, () => ({
      getScrollableNode: () => scroller.current,
      getState: () => ({ listen: () => () => {}, isFollowingEnd: true }),
      anchorVisibleContent: () => undefined,
      scrollToEnd: () => void shown.toEnd++,
    }))
    // Landed where it opens at once.
    queueMicrotask(onReady)
    return createElement(
      'div',
      { ref: scroller },
      data.map((item, index) => renderItem({ item, index })),
    )
  },
}))

const { TranscriptList } = await import('../src/views/agent/components/TranscriptList')

const VIEW = 600

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'performance', 'Date'],
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  shown.away = []
})

/**
 * A thread of `height` px read at `top`, with a disclosure `at` px down it: a turn still running, so a working line
 * and the space after it follow the disclosure. Pressing opens or closes `opens` px under it.
 */
async function thread({ height = 2000, top = 1400, at = 1800, opens = 120 } = {}) {
  const page = { height, top }
  const list = () =>
    createElement(TranscriptList, {
      rows: [
        {
          key: 'turn:message:a',
          render: () => createElement('button', { 'aria-expanded': 'false' }, 'Ran 2 commands'),
        },
      ],
      header: null,
      initial: undefined,
      everything: false,
      pinned: null,
      working: true,
    })
  const view = render(list())
  const trigger = view.getByRole('button')
  // How far down the thread the pressed row is now: content above it can go.
  let place = at
  const scroller = trigger.parentElement!.parentElement!
  const clamp = () => (page.top = Math.max(0, Math.min(page.top, page.height - VIEW)))
  Object.defineProperties(scroller, {
    clientHeight: { get: () => VIEW },
    scrollHeight: { get: () => page.height },
    scrollTop: {
      get: () => page.top,
      set: (value: number) => {
        page.top = value
        clamp()
      },
    },
  })
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: VIEW }) as DOMRect
  trigger.getBoundingClientRect = () => ({ top: place - page.top, bottom: place - page.top + 24 }) as DOMRect
  const run = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const grow = (by: number) => {
    page.height += by
    clamp()
  }
  await run(20)
  return {
    page,
    run,
    grow,
    scroller,
    /** The chat view describes its rows again, as it does with every change. */
    update: () => act(async () => view.rerender(list())),
    /** What is left below the view. */
    gap: () => page.height - VIEW - page.top,
    top: () => place - page.top,
    /** Content above the pressed row goes, as a Show less under a long message takes it. */
    removeAbove(by: number) {
      place -= by
      grow(-by)
    },
    async press() {
      const opening = trigger.getAttribute('aria-expanded') === 'false'
      shown.away = []
      await act(async () => {
        fireEvent.click(trigger)
      })
      trigger.setAttribute('aria-expanded', String(opening))
      grow(opening ? opens : -opens)
    },
  }
}

it('finishes at the end, still following, when a row opened there stays in view', async () => {
  const page = await thread()
  await page.press()
  await page.run(100)
  // More of the running turn arrives while the view is on its way.
  page.grow(40)
  await page.run(1500)
  expect(page.gap()).toBe(0)
  expect(page.top()).toBe(400 - 160)
  expect(shown.following).toBe(true)
  // The way back was never offered, not for a frame of the glide.
  expect(shown.away).not.toContain(true)
})

it('keeps a row whose opened part is too tall at the top, and lets later output arrive below', async () => {
  const page = await thread({ opens: 900 })
  await page.press()
  await page.run(1500)
  expect(page.top()).toBeCloseTo(16, 0)
  expect(shown.following).toBe(false)
  expect(shown.away.at(-1)).toBe(true)
  page.grow(200)
  await page.run(500)
  expect(page.top()).toBeCloseTo(16, 0)
})

it('follows again when closing a tall part brings the end back into view', async () => {
  const page = await thread({ opens: 900 })
  await page.press()
  await page.run(1500)
  await page.press()
  await page.run(100)
  expect(page.gap()).toBe(0)
  expect(shown.following).toBe(true)
  expect(shown.away.at(-1) ?? false).toBe(false)
})

it('stays at the end when a row is closed there', async () => {
  const page = await thread()
  await page.press()
  await page.run(1500)
  await page.press()
  await page.run(100)
  expect(page.gap()).toBe(0)
  expect(shown.following).toBe(true)
  expect(shown.away).not.toContain(true)
})

it('keeps holding a row closed at the end until the list has its new height', async () => {
  const page = await thread()
  await act(async () => {
    page.scroller.querySelector('button')!.setAttribute('aria-expanded', 'true')
    fireEvent.click(page.scroller.querySelector('button')!)
  })
  // The list takes the new height in only after the first frame, so the end reads as before until then.
  await page.run(20)
  page.removeAbove(900)
  // The list, not following yet, keeps some other row still: the view is left short of the end.
  page.page.top = 100
  await page.run(100)
  expect(page.top()).toBe(400)
  expect(page.gap()).toBe(0)
  expect(shown.following).toBe(true)
})

it('moves only as far as what opened when the reader is not at the end', async () => {
  const page = await thread({ top: 1000, at: 1300 })
  await page.press()
  await page.run(1500)
  expect(page.gap()).toBeGreaterThan(0)
  expect(shown.following).toBe(false)
})

it('stays where the reader scrolls up to when the list went to the end just before', async () => {
  const page = await thread()
  // New text, and the list's own scroll to the end, which is heard only after the reader's wheel.
  page.grow(100)
  page.page.top = 1500
  await act(async () => {
    fireEvent.wheel(page.scroller, { deltaY: -200 })
    fireEvent.scroll(page.scroller)
  })
  expect(shown.following).toBe(false)
  page.page.top = 1300
  await act(async () => {
    fireEvent.scroll(page.scroller)
  })
  expect(shown.following).toBe(false)
  expect(shown.away.at(-1)).toBe(true)
  // Back down to the end by their own wheel: it follows again.
  await act(async () => {
    fireEvent.wheel(page.scroller, { deltaY: 200 })
    page.page.top = 1500
    fireEvent.scroll(page.scroller)
  })
  expect(shown.following).toBe(true)
})

it('lets go as a finger drags older text into view, and follows again once it is dragged back', async () => {
  const page = await thread()
  const drag = (from: number, to: number, top: number) =>
    act(async () => {
      fireEvent.touchStart(page.scroller, { touches: [{ clientY: from }] })
      fireEvent.touchMove(page.scroller, { touches: [{ clientY: to }] })
      page.page.top = top
      fireEvent.scroll(page.scroller)
    })
  await drag(300, 400, 1300)
  expect(shown.following).toBe(false)
  await drag(400, 300, 1400)
  expect(shown.following).toBe(true)
})

it('keeps the last row in the page and goes to it when the end moved without a word', async () => {
  const chat = await thread({ height: 2000, top: 1400 })
  expect(shown.kept).toEqual(['turn:message:a'])
  shown.toEnd = 0
  await chat.run(1000)
  expect(shown.toEnd).toBe(0)
  chat.grow(80)
  await chat.update()
  await chat.run(1000)
  expect(shown.toEnd).toBe(1)
})

it('leaves a reader who moved away from the end where they are', async () => {
  const chat = await thread({ height: 2000, top: 1400 })
  await act(async () => {
    fireEvent.wheel(chat.scroller, { deltaY: -300 })
  })
  chat.page.top = 1000
  shown.toEnd = 0
  await chat.update()
  await chat.run(1000)
  expect(shown.kept).toEqual([])
  expect(shown.toEnd).toBe(0)
})
