// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { createElement as h, Fragment } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { keptView } from '../src/lib/keptView'
import { BesideSlot, PaneHome } from '../src/workspace/PaneSlots'

/**
 * jsdom moves an element with its scroll positions; a browser does not. These are Chromium's rules: taken off the page a
 * position is gone, and `moveBefore` gives it back when the box is next laid out (read, or drawn), or drops it when the
 * box is skipped by then. Taking away the place an element was moved out of before the next layout crashes the window.
 */
const places = new Map<Element, number>()
const waiting = new Set<Element>()
const leftUnlaid = new Set<Node>()
let scrolls = 0
const inside = (node: Node) => [...places.keys()].filter((element) => node.contains(element))
const drawn = () => {
  for (const element of waiting) if (element.closest('[data-view-kept]')) places.set(element, 0)
  waiting.clear()
  leftUnlaid.clear()
}
const real = { append: Element.prototype.append, removeChild: Node.prototype.removeChild }

beforeEach(() => {
  places.clear()
  waiting.clear()
  leftUnlaid.clear()
  scrolls = 0
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    waiting.delete(this)
    return places.get(this) ?? 0
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, top: number) {
    scrolls++
    places.set(this, top)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => {
    leftUnlaid.clear()
    return 0
  })
  const lose = (node: Node) => inside(node).forEach((element) => places.set(element, 0))
  Element.prototype.append = function (...nodes) {
    for (const node of nodes) if (typeof node !== 'string' && node.isConnected) lose(node)
    real.append.apply(this, nodes)
  }
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if ([...leftUnlaid].some((place) => child.contains(place))) throw new Error('The window crashed')
    lose(child)
    return real.removeChild.call(this, child) as T
  }
  Element.prototype.moveBefore = function (this: Element, node: Node) {
    if (!node.isConnected || !this.isConnected) throw new Error('moveBefore takes only what is on the page')
    leftUnlaid.add(node.parentNode!)
    this.insertBefore(node, null)
    inside(node).forEach((element) => waiting.add(element))
  } as Element['moveBefore']
})
afterEach(() => {
  cleanup()
  Element.prototype.append = real.append
  Node.prototype.removeChild = real.removeChild
  delete (Element.prototype as Partial<Element>).moveBefore
  vi.restoreAllMocks()
})

/** The window: every kept pane at home, and the one open beside the chat in the chat's Threads tab. */
function Window({
  panes,
  main,
  beside,
  tab = true,
}: {
  panes: string[]
  main: string
  beside?: string
  tab?: boolean
}) {
  const shown = tab ? beside : undefined
  return h(
    Fragment,
    null,
    ...panes.map((pane) =>
      h(
        PaneHome,
        { key: pane, pane, away: pane === shown, children: null },
        h('section', keptView(pane === main || pane === shown), h('div', { 'data-transcript': pane })),
      ),
    ),
    beside && h('div', { key: 'side' }, h(BesideSlot, { pane: beside, visible: tab })),
  )
}
const transcript = (pane: string) => document.querySelector(`[data-transcript="${pane}"]`)!
const isBeside = (pane: string) => !!transcript(pane).closest('[data-beside]')

function open(props: Parameters<typeof Window>[0]) {
  const view = render(h(Window, props))
  drawn()
  return (next: Parameters<typeof Window>[0]) => {
    view.rerender(h(Window, next))
    drawn()
  }
}
const panes = ['chat', 'fix', 'docs']

for (const browser of ['with moveBefore', 'without moveBefore']) {
  it(`keeps where every thread was read, wherever its pane goes, ${browser}`, () => {
    if (browser === 'without moveBefore') delete (Element.prototype as Partial<Element>).moveBefore
    const show = open({ panes, main: 'chat', beside: 'fix' })
    places.set(transcript('chat'), 900)
    places.set(transcript('fix'), 12904)
    const kept = (beside: string | null) => {
      expect(places.get(transcript('chat'))).toBe(900)
      expect(places.get(transcript('fix'))).toBe(12904)
      for (const pane of panes) expect(isBeside(pane)).toBe(pane === beside)
    }
    // Back to the list, and the same thread again.
    show({ panes, main: 'chat' })
    kept(null)
    show({ panes, main: 'chat', beside: 'fix' })
    kept('fix')
    // Straight to another thread and back.
    show({ panes, main: 'chat', beside: 'docs' })
    kept('docs')
    show({ panes, main: 'chat', beside: 'fix' })
    kept('fix')
    // Another tab of the panel, and the Threads tab again.
    show({ panes, main: 'chat', beside: 'fix', tab: false })
    kept(null)
    show({ panes, main: 'chat', beside: 'fix' })
    kept('fix')
    // Full size, and beside its chat again.
    show({ panes, main: 'fix' })
    kept(null)
    show({ panes, main: 'chat', beside: 'fix' })
    kept('fix')
  })
}

it('scrolls nothing itself where the browser keeps the place', () => {
  const show = open({ panes, main: 'chat', beside: 'fix' })
  places.set(transcript('fix'), 12904)
  show({ panes, main: 'chat' })
  show({ panes, main: 'chat', beside: 'fix' })
  expect(scrolls).toBe(0)
})

it('lays the page out before the place a pane left goes away', () => {
  const show = open({ panes, main: 'chat', beside: 'fix' })
  expect(() => show({ panes, main: 'docs' })).not.toThrow()
  expect(isBeside('fix')).toBe(false)
})

it('draws a thread first opened beside a chat there, and lets a closed one go', () => {
  const show = open({ panes: ['chat'], main: 'chat' })
  show({ panes: ['chat', 'new'], main: 'chat', beside: 'new' })
  expect(isBeside('new')).toBe(true)
  show({ panes: ['chat'], main: 'chat' })
  expect(transcript('new')).toBeNull()
})
