import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AppSidebar } from '../src/navigation/AppSidebar'

vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))

const render = () =>
  renderToStaticMarkup(
    createElement(AppSidebar, {
      collapsed: true,
      current: 'threads',
      counts: { running: 0, needsYou: 0, pullRequests: 0 },
      onPlace() {},
      onNewThread() {},
      onSearch() {},
      threads: null,
      footer: null,
    }),
  )

it('tops the rail with Ramu’s mark, then New thread and Search with their shortcuts', () => {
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

it('no longer offers Ramu’s chat among the places', () => {
  expect(render()).not.toContain('Ramu’s chat')
})
