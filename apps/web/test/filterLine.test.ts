// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ListTools } from '../src/components/list-tools'
import { toolsRoom } from '../src/workspace/paneSizes'

/** What the filters take with their values whole, and the room of the line. */
const FILTERS = 220
let room = 0
const measuring = new Set<() => void>()
const resize = (next: number) => {
  room = next
  act(() => measuring.forEach((measure) => measure()))
}
beforeEach(() => {
  Element.prototype.getAnimations = () => []
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly measure: () => void) {}
      observe() {
        measuring.add(this.measure)
      }
      unobserve() {}
      disconnect() {
        measuring.delete(this.measure)
      }
    },
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('aria-hidden') ? FILTERS : 0
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const onChange = vi.fn()
const onClear = vi.fn()
const tools = (state = '', repository = '', query = '') =>
  createElement(ListTools, {
    label: 'Search pull requests',
    query,
    filters: [
      {
        key: 'state',
        label: 'State',
        value: state,
        options: [
          { value: '', label: 'All states' },
          { value: 'open', label: 'Open' },
        ],
      },
      {
        key: 'repository',
        label: 'Repository',
        value: repository,
        options: [
          { value: '', label: 'All repositories' },
          { value: 'api', label: 'api' },
        ],
        search: 'Search repositories',
      },
    ],
    onChange,
    narrowed: [state, repository, query].filter(Boolean).length,
    onClear,
  })
const button = (name: string | RegExp) => screen.queryByRole('button', { name })

it('puts the filters behind one button just where they stop fitting whole, and back a little past it', () => {
  room = toolsRoom(FILTERS)
  render(tools())
  expect(button(/^State/)).toBeTruthy()
  expect(button('Filters')).toBeNull()
  resize(toolsRoom(FILTERS) - 1)
  expect(button(/^State/)).toBeNull()
  expect(button('Filters')).toBeTruthy()
  // The search keeps the line.
  expect(screen.getByRole('textbox', { name: 'Search pull requests' })).toBeTruthy()
  resize(toolsRoom(FILTERS) + 23)
  expect(button('Filters')).toBeTruthy()
  resize(toolsRoom(FILTERS) + 24)
  expect(button('Filters')).toBeNull()
})

it('counts the filters in use, opens the same choices, and clears them from the button', async () => {
  room = 220
  const view = render(tools('open', 'api', 'words'))
  // The search is in sight, so only the two filters count.
  const all = button('Filters: 2 active')!
  expect(all.textContent).toBe('2')
  fireEvent.click(all)
  fireEvent.click(await vi.waitFor(() => screen.getByRole('button', { name: /^State/ })))
  fireEvent.click(await vi.waitFor(() => screen.getByRole('menuitemradio', { name: 'All states' })))
  expect(onChange).toHaveBeenLastCalledWith('state', '')
  // Choosing leaves the filters open for the next one.
  view.rerender(tools('', 'api'))
  expect(screen.getByRole('button', { name: 'Repository' })).toBeTruthy()
  view.unmount()
  render(tools('open'))
  fireEvent.click(button('Clear filters')!)
  expect(onClear).toHaveBeenCalledOnce()
})
