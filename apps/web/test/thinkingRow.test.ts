import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ThinkingRow } from '../src/views/agent/components/ThinkingRow'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/ChatMarkdown', () => ({ chatMarkdownComponents: {} }))

it('reads as one line in the tool rows’ style: its label, then the thought’s first sentence', () => {
  for (const active of [false, true]) {
    // A finished paragraph: a thought that ended, or one streaming past its first paragraph.
    const html = renderToStaticMarkup(
      createElement(ThinkingRow, { text: 'Checking the config next. Then the env.\n\n', active }),
    )
    expect(html).toContain('lucide-lightbulb')
    expect(html).toMatch(
      new RegExp(`<span[^>]*tool-summary[^>]*>${active ? 'Thinking' : 'Thought'} · Checking the config next\\.<`),
    )
    // No quoted preview under the row, and no bar down its side.
    expect(html).not.toContain('thinking-line')
    expect(html).not.toContain('border-l-2')
    expect(html).not.toContain('Then the env')
    expect(html).not.toContain('sr-only')
  }
})

it('shows only the title, not half a sentence, while a thought is still on its first paragraph', () => {
  const html = renderToStaticMarkup(createElement(ThinkingRow, { text: 'Checking the conf', active: true }))
  expect(html).not.toContain('Checking the conf')
  expect(html).not.toContain('thinking-line')
  expect(html).toContain('Thinking')
  expect(html).toContain('lucide-chevron-right')
  expect(html).not.toContain('lucide-chevron-down')
})
