import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ThinkingRow } from '../src/views/agent/components/ThinkingRow'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/ChatMarkdown', () => ({ chatMarkdownComponents: {} }))

it('titles the row and quotes the thought itself beneath it', () => {
  for (const active of [false, true]) {
    // A finished paragraph: a thought that ended, or one streaming past its first paragraph.
    const html = renderToStaticMarkup(createElement(ThinkingRow, { text: 'Checking the config next\n\n', active }))
    expect(html).toContain('lucide-lightbulb')
    expect(html).toContain(active ? 'Thinking' : 'Thought')
    expect(html).toMatch(/<p[^>]*thinking-line[^>]*>.*Checking the config next/)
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
