import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { TurnRunning, TurnSummary } from '../src/views/agent/components/TurnSummary'
vi.mock('../src/i18n', () => ({ useLanguage() {} }))
it('uses the muted tool-row color for the summary label', () => {
  const html = renderToStaticMarkup(createElement(TurnSummary, { label: 'Worked for 20s', children: 'steps' }))
  expect(html).toMatch(/class="[^"]*text-muted-foreground[^"]*">Worked for 20s/)
})

it('composes the marker and collapsible as one native keyboard-operable button', () => {
  const html = renderToStaticMarkup(createElement(TurnSummary, { label: 'Worked for 20s', children: 'steps' }))
  const buttons = html.match(/<button\b[^>]*>/g) ?? []
  expect(buttons).toHaveLength(1)
  expect(buttons[0]).toContain('type="button"')
  expect(buttons[0]).toContain('aria-expanded="false"')
  expect(buttons[0]).toContain('data-slot="collapsible-trigger"')
})

it('draws the summary and the running line alike, as wide as the turn and with no rule under them', () => {
  for (const html of [
    renderToStaticMarkup(createElement(TurnSummary, { label: 'Worked for 20s', children: 'steps' })),
    renderToStaticMarkup(createElement(TurnRunning, { label: 'Working for 12s' })),
  ]) {
    const button = html.match(/<button\b[^>]*>/)?.[0] ?? ''
    expect(button).not.toMatch(/\bborder-b\b/)
    expect(button).toMatch(/\bw-full\b/)
  }
})
