// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EARLIER_FILLS } from '@ramu/shared/chat/earlierFill'

const page = vi.hoisted(() => ({ rows: 0, viewport: null as unknown as HTMLElement }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
// Each row is 100 high in a view of 300.
vi.mock('@legendapp/list/react', () => ({
  LegendList: ({ ref, onReady, data }: { ref: (list: unknown) => void; onReady: () => void; data: unknown[] }) => {
    page.rows = data.length
    useLayoutEffect(() => {
      ref({
        getScrollableNode: () => page.viewport,
        scrollToEnd: async () => {},
        getState: () => ({ listen: () => () => {} }),
      })
      onReady()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the list lands
    }, [])
    return null
  },
}))
vi.mock('../src/views/agent/components/ScrollToLatestButton', () => ({
  TRANSCRIPT_END_SPACE_CLASS: '',
  ScrollToLatestButton: () => null,
}))
const { TranscriptList } = await import('../src/views/agent/components/TranscriptList')

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  page.viewport = document.createElement('div')
  Object.defineProperty(page.viewport, 'clientHeight', { get: () => 300 })
  Object.defineProperty(page.viewport, 'scrollHeight', { get: () => Math.max(300, page.rows * 100) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mount(first: number) {
  let rows = first
  const onFill = vi.fn()
  const root = createRoot(document.createElement('div'))
  const draw = async (filling = false) => {
    await act(async () =>
      root.render(
        createElement(TranscriptList, {
          rows: Array.from({ length: rows }, (_, index) => ({ key: `turn:${rows - index}`, render: () => null })),
          header: null,
          initial: undefined,
          everything: false,
          pinned: null,
          working: false,
          onFill,
          filling,
        }),
      ),
    )
    await act(async () => void vi.advanceTimersByTime(200))
  }
  /** What `onFill` brings: `count` rows, a moment later. */
  const arrive = async (count: number) => {
    await draw(true)
    rows += count
    await draw(false)
  }
  return { draw, arrive, onFill }
}

it('brings in earlier turns by itself until they fill the view, and none after', async () => {
  const list = mount(1)
  await list.draw()
  expect(list.onFill).toHaveBeenCalledTimes(1)
  await list.arrive(1)
  expect(list.onFill).toHaveBeenCalledTimes(2)
  await list.arrive(4)
  await list.arrive(1)
  expect(list.onFill).toHaveBeenCalledTimes(2)
})

it('gives up when what comes adds nothing to see', async () => {
  const list = mount(1)
  await list.draw()
  for (let time = 0; time < EARLIER_FILLS * 2; time++) await list.arrive(0)
  expect(list.onFill).toHaveBeenCalledTimes(EARLIER_FILLS)
})

it('asks for nothing when the view is already full', async () => {
  const list = mount(8)
  await list.draw()
  expect(list.onFill).not.toHaveBeenCalled()
})
