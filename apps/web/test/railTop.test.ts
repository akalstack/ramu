import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { MARK } from '@ramu/shared/brandMark'
import { AppSidebar, SidebarTitle } from '../src/navigation/AppSidebar'

vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys, NEW_CHAT_KEYS: 'mod+shift+n' }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en', formatLocale: () => 'en' }))

const render = (collapsed = true, onNewChat?: () => void) =>
  renderToStaticMarkup(
    createElement(AppSidebar, {
      collapsed,
      current: 'threads',
      counts: { running: 0, needsYou: 0, pullRequests: 0 },
      onPlace() {},
      onNewThread() {},
      onNewChat,
      onSearch() {},
      threads: createElement('div', { 'data-threads': true }),
      footer: null,
    }),
  )

it('tops the folded rail with Ramu’s mark, then New thread and Search with their shortcuts', () => {
  const html = render()
  const mark = html.indexOf('aria-label="Ramu"')
  const newThread = html.search(/aria-label="New thread \(mod\+n\)"/)
  const search = html.search(/aria-label="Search \(mod\+k\)"/)
  const places = html.indexOf('aria-label="Places"')
  expect(mark).toBeGreaterThan(-1)
  expect(newThread).toBeGreaterThan(mark)
  expect(search).toBeGreaterThan(newThread)
  expect(places).toBeGreaterThan(search)
  expect(html).toMatch(/title="New thread \(mod\+n\)"/)
})

it('keeps Customize at the rail’s foot, after the work places, with its ⌘7', () => {
  const html = render()
  const artifacts = html.search(/aria-label="More"/)
  const customize = html.search(/aria-label="Customize \(mod\+7\)"/)
  expect(artifacts).toBeGreaterThan(-1)
  expect(customize).toBeGreaterThan(artifacts)
  expect(customize).toBeGreaterThan(html.indexOf('aria-label="Setup"'))
  expect(html).toContain('data-place="customize"')
})

it('no longer offers Ramu’s chat among the places', () => {
  expect(render()).not.toContain('Ramu’s chat')
})

it('open, starts the thread list at the top, with no logo, Search or New thread of its own', () => {
  const html = render(false)
  const places = html.indexOf('aria-label="Places"')
  const threads = html.indexOf('data-threads')
  expect(threads).toBeGreaterThan(places)
  expect(html).not.toContain('aria-label="Ramu"')
  expect(html).not.toMatch(/aria-label="(Search|New thread) \(/)
})

it('puts the logo, then Search and New thread, in the title bar, the buttons kept out of the window drag', () => {
  const html = renderToStaticMarkup(createElement(SidebarTitle, { onNewThread() {}, onSearch() {} }))
  const logo = html.indexOf('aria-label="Ramu"')
  const search = html.search(/aria-label="Search \(mod\+k\)"/)
  const newThread = html.search(/aria-label="New thread \(mod\+n\)"/)
  expect(logo).toBeGreaterThan(-1)
  expect(search).toBeGreaterThan(logo)
  expect(newThread).toBeGreaterThan(search)
  // The logo: the mark, then the name in the app's font.
  expect(html).toContain(`d="${MARK.stem}"`)
  expect(html).toMatch(/aria-hidden="true">Ramu<\/span>/)
  expect(html.match(/\[-webkit-app-region:no-drag\]/g)).toHaveLength(2)
  // A narrow sidebar keeps the icon and drops the name.
  expect(html).toContain('@max-[180px]:hidden')
})

it('tops the folded rail with the mark alone', () => {
  const html = render()
  expect(html).toContain(`d="${MARK.stem}"`)
  expect(html).not.toMatch(/>Ramu</)
})

it('with chats on, New offers chat or thread from a menu, in the title bar and on the folded rail', () => {
  const title = renderToStaticMarkup(createElement(SidebarTitle, { onNewThread() {}, onNewChat() {}, onSearch() {} }))
  for (const html of [title, render(true, () => {})]) {
    expect(html).toMatch(
      /aria-label="New chat or thread"[^>]*aria-haspopup="menu"|aria-haspopup="menu"[^>]*aria-label="New chat or thread"/,
    )
    expect(html).not.toMatch(/aria-label="New thread \(mod\+n\)"/)
  }
})

it('with chats off, New starts a thread at once, with no menu', () => {
  const title = renderToStaticMarkup(createElement(SidebarTitle, { onNewThread() {}, onSearch() {} }))
  for (const html of [title, render()]) {
    expect(html).toMatch(/aria-label="New thread \(mod\+n\)"/)
    expect(html).not.toContain('New chat')
    // The only menu on the rail is More's.
    expect(html.match(/aria-haspopup/g)?.length ?? 0).toBe(html === title ? 0 : 1)
  }
})
