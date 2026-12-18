import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PageTabs } from '../src/components/page-tabs'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatCount: (count: number) => String(count),
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))

const render = (tab: { badge?: number; count?: number }) =>
  renderToStaticMarkup(
    createElement(PageTabs, {
      label: 'Show',
      value: 'open',
      onChange: () => {},
      tabs: [{ value: 'open', label: 'Open', ...tab }],
    }),
  )

it('shows only the amber badge when something waits on the person, never a second count beside it', () => {
  const html = render({ badge: 3, count: 53 })
  expect(html).toContain('>3<')
  expect(html).not.toContain('53')
})

it('shows the plain count when nothing waits on the person', () => {
  expect(render({ count: 53 })).toContain('>53<')
})
