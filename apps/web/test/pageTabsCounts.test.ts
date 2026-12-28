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

const render = (tab: { count?: number }) =>
  renderToStaticMarkup(
    createElement(PageTabs, {
      label: 'Show',
      value: 'open',
      onChange: () => {},
      tabs: [{ value: 'open', label: 'Open', ...tab }],
    }),
  )

it('shows a tab’s count as a plain number, and none for nothing', () => {
  expect(render({ count: 53 })).toContain('>53<')
  expect(render({ count: 53 })).not.toContain('need you')
  expect(render({ count: 0 })).not.toContain('>0<')
})
