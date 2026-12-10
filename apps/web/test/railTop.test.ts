import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AppSidebar } from '../src/navigation/AppSidebar'

vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))

const render = (collapsed = true) =>
  renderToStaticMarkup(
    createElement(AppSidebar, {
      collapsed,
      current: 'threads',
      counts: { running: 0, needsYou: 0, pullRequests: 0 },
      onPlace() {},
      onNewThread() {},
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
  const artifacts = html.search(/aria-label="Artifacts \(mod\+6\)"/)
  const customize = html.search(/aria-label="Customize \(mod\+7\)"/)
  expect(artifacts).toBeGreaterThan(-1)
  expect(customize).toBeGreaterThan(artifacts)
  expect(customize).toBeGreaterThan(html.indexOf('aria-label="Setup"'))
  expect(html).toContain('data-place="customize"')
})

it('no longer offers Ramu’s chat among the places', () => {
  expect(render()).not.toContain('Ramu’s chat')
})

it('open, puts Ramu’s mark, Search and New thread over the threads instead of on the rail', () => {
  const html = render(false)
  const places = html.indexOf('aria-label="Places"')
  const mark = html.indexOf('aria-label="Ramu"')
  const search = html.search(/aria-label="Search \(mod\+k\)"/)
  const newThread = html.search(/aria-label="New thread \(mod\+n\)"/)
  const threads = html.indexOf('data-threads')
  expect(mark).toBeGreaterThan(places)
  expect(search).toBeGreaterThan(mark)
  expect(newThread).toBeGreaterThan(search)
  expect(threads).toBeGreaterThan(newThread)
  expect(html.match(/aria-label="Ramu"/g)).toHaveLength(1)
})
