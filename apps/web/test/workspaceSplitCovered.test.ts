// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
const { DIVIDER } = await import('../src/workspace/paneSizes')
const { WorkspaceSplit } = await import('../src/workspace/WorkspaceSplit')

let room = 1400
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width: room }) as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const split = (primaryCollapsed: boolean) =>
  createElement(WorkspaceSplit, {
    id: 'thread.editor',
    open: true,
    label: 'Resize',
    content: 'compact',
    primaryCollapsed,
    primary: createElement('p', null, 'conversation'),
    secondary: null,
  })

it('keeps the conversation as wide as it comes back under a maximized panel, and draws none of it', () => {
  room = 1400
  const view = render(split(false))
  const conversation = view.getByText('conversation')
  const box = conversation.parentElement!
  expect(box.style.width).toBe('100%')
  const [track] = [...view.container.firstElementChild!.children]
  expect(track!.contains(box)).toBe(true)
  view.rerender(split(true))
  expect(view.getByText('conversation')).toBe(conversation)
  expect(box.style.contentVisibility).toBe('hidden')
  // Its track is empty meanwhile; what it had beside the panel is what it keeps.
  const width = Number.parseFloat(box.style.width)
  expect(width).toBeGreaterThanOrEqual(420)
  expect(width).toBeLessThan(room)
  view.rerender(split(false))
  expect(box.style.width).toBe('100%')
  expect(box.style.contentVisibility).toBe('')
})

it('keeps the whole room where the two do not fit beside each other', () => {
  room = 600
  const view = render(split(true))
  expect(view.getByText('conversation').parentElement!.style.width).toBe(`${room - DIVIDER}px`)
})
