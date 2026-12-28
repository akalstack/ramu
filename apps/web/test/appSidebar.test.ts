import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Section } from '@ramu/shared/sections'
import { AppSidebar, TitleNav } from '../src/navigation/AppSidebar'
import { moveInOrder, parseSidebarOrder, parseSidebarRows } from '../src/navigation/sidebarRows'

const saved = vi.hoisted(() => ({ rows: null as string | null, order: null as string | null }))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => (key === 'ramu.sidebar-order' ? saved.order : saved.rows),
    setItem() {},
    removeItem() {},
    subscribe: () => () => {},
  },
}))
vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys, NEW_CHAT_KEYS: 'mod+shift+n' }))
vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
  useLanguage: () => 'en',
  formatLocale: () => 'en',
  formatCount: (count: number) => String(count),
}))

beforeEach(() => {
  saved.rows = null
  saved.order = null
})

const render = (current: Section = 'threads', onNewChat?: () => void, counts = { needsYou: 0, pullRequests: 0 }) =>
  renderToStaticMarkup(
    createElement(AppSidebar, {
      current,
      starting: false,
      counts,
      pullRequestsText: `${counts.pullRequests} need you, 2 of them in Needs you`,
      onPlace() {},
      onNewThread() {},
      onNewChat,
      onSearch() {},
      threads: createElement('div', { 'data-threads': true }),
      footer: createElement('div', { 'data-footer': true }),
    }),
  )

it('is one column: name and Search, New, the places, More, the threads, then the account', () => {
  const html = render()
  const order = [
    'aria-label="Ramu"',
    'aria-label="Search (mod+k)"',
    '>New thread<',
    'data-place="needs-you"',
    'data-place="pulls"',
    'data-place="issues"',
    'data-place="customize"',
    'aria-label="More"',
    'data-threads',
    'data-footer',
  ].map((part) => html.indexOf(part))
  expect(order.every((at, index) => at > (order[index - 1] ?? -1))).toBe(true)
  expect(html).not.toContain('data-place="artifacts"')
})

it('starts a chat from the New row while chats are on', () => {
  expect(render('threads', () => {})).toContain('>New project<')
  expect(render()).not.toContain('New project')
})

it('counts what waits on the person on its rows, and marks the place on screen', () => {
  const html = render('needs-you', undefined, { needsYou: 3, pullRequests: 2 })
  expect(html).toContain('aria-description="3 need you"')
  expect(html).toContain('aria-description="2 need you, 2 of them in Needs you"')
  expect(html).toMatch(/aria-current="true"[^>]*data-place="needs-you"|data-place="needs-you"[^>]*aria-current="true"/)
})

it('stays as it is in Customize: the same rows and threads, with Customize selected', () => {
  const html = render('customize')
  expect(html).toMatch(/aria-current="true"[^>]*data-place="customize"|data-place="customize"[^>]*aria-current="true"/)
  // Only the chosen row is filled, and it keeps that fill under the pointer.
  const chosen = html.match(/<button[^>]*data-place="customize"[^>]*>/)![0]
  expect(chosen.match(/(?<![\w:-])hover:bg-[^\s"]+/g)).toEqual(['hover:bg-(--row-selected-hover)'])
  expect(html.match(/(?<![\w:-])bg-\(--row-selected\)/g)).toHaveLength(1)
  const unmarked = (markup: string) => markup.replace(/ (class|aria-current)="[^"]*"/g, '')
  expect(unmarked(html)).toBe(unmarked(render('threads')))
})

it('shows the rows the person chose, skipping what it cannot read', () => {
  saved.rows = '["issues","someday"]'
  const html = render()
  expect(html).toContain('data-place="issues"')
  expect(html).not.toContain('data-place="pulls"')
  expect(html).toContain('data-place="needs-you"')
  expect(parseSidebarRows('nonsense')).toEqual(parseSidebarRows(null))
})

it('keeps old saved rows working and applies the saved order to shown rows and the rest', () => {
  expect(parseSidebarRows('["customize","pulls"]')).toEqual(['pulls', 'customize'])
  expect(parseSidebarOrder(null)).toEqual(['pulls', 'issues', 'routines', 'artifacts', 'customize'])
  expect(parseSidebarOrder('["artifacts","x","artifacts","pulls"]')).toEqual([
    'artifacts',
    'pulls',
    'issues',
    'routines',
    'customize',
  ])
  expect(parseSidebarOrder('nonsense')).toEqual(parseSidebarOrder(null))
  expect(parseSidebarRows('["pulls","artifacts"]', '["artifacts","pulls"]')).toEqual(['artifacts', 'pulls'])
  saved.rows = '["pulls","artifacts","customize","routines"]'
  saved.order = '["customize","artifacts","pulls"]'
  const html = render()
  expect(html.indexOf('data-place="customize"')).toBeLessThan(html.indexOf('data-place="artifacts"'))
  expect(html.indexOf('data-place="artifacts"')).toBeLessThan(html.indexOf('data-place="pulls"'))
})

it('lists Pull requests, Issues and Customize by default, with Artifacts in More', () => {
  expect(parseSidebarRows(null)).toEqual(['pulls', 'issues', 'customize'])
  const html = render()
  expect(html).toContain('data-place="issues"')
  expect(html).not.toContain('data-place="artifacts"')
})

it('keeps a saved choice, and moves the previous default to the new one', () => {
  expect(parseSidebarRows('["pulls","artifacts","customize"]')).toEqual(['pulls', 'issues', 'customize'])
  expect(
    parseSidebarRows('["customize","pulls","artifacts"]', '["pulls","issues","routines","artifacts","customize"]'),
  ).toEqual(['pulls', 'issues', 'customize'])
  expect(parseSidebarRows('["pulls","artifacts","customize"]', '["artifacts","pulls"]')).toEqual([
    'artifacts',
    'pulls',
    'customize',
  ])
  expect(parseSidebarRows('["pulls","artifacts"]')).toEqual(['pulls', 'artifacts'])
  expect(parseSidebarRows('["pulls","artifacts","customize","routines"]')).toEqual([
    'pulls',
    'routines',
    'artifacts',
    'customize',
  ])
})

it('moves an item to where another is', () => {
  expect(moveInOrder(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a'])
  expect(moveInOrder(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
  expect(moveInOrder(['a', 'b'], 'a', 'z')).toEqual(['a', 'b'])
})

const titleNav = (collapsed: boolean) =>
  renderToStaticMarkup(
    createElement(TitleNav, {
      toggle: createElement('i', { 'data-toggle': true }),
      collapsed,
      canBack: true,
      canForward: false,
      onBack() {},
      onForward() {},
      onNewThread() {},
      onSearch() {},
    }),
  )

it('has Back and Forward in the window bar, and New and Search there while the sidebar is hidden', () => {
  const open = titleNav(false)
  expect(open).toContain('aria-label="Go back (mod+[)"')
  expect(open).toMatch(/disabled=""[^>]*aria-label="Go forward|aria-label="Go forward[^>]*disabled=""/)
  expect(open).not.toContain('aria-label="Search')
  const hidden = titleNav(true)
  expect(hidden).toContain('aria-label="New thread (mod+n)"')
  expect(hidden).toContain('aria-label="Search (mod+k)"')
})

it('pins only New: the places scroll with the threads, under a fade that starts hidden', () => {
  const html = render()
  const scroll = html.indexOf('overlay-scroll-area')
  expect(html.indexOf('sidebar-new-thread')).toBeLessThan(scroll)
  expect(html.indexOf('data-place="needs-you"')).toBeGreaterThan(scroll)
  expect(html.indexOf('data-footer')).toBeGreaterThan(scroll)
  expect(html).toContain('sidebar-scroll-fade')
  expect(html).not.toContain('data-scrolled')
})
