import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { CommandBox, ToolAsked, ToolPrinted } from '../src/chat/ToolText'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const colored = vi.hoisted(() => vi.fn<(source: string) => string[] | null>(() => null))
vi.mock('../src/editor/colorize', () => ({ useColorizedLines: colored }))

it('shows a command and its options without headings, each part named and copied on its own', () => {
  const html = renderToStaticMarkup(
    createElement(ToolAsked, { ask: { command: 'git status', fields: [{ name: 'Timeout', value: '5' }] } }),
  )
  expect(html).toContain('aria-label="Input"')
  expect(html).not.toContain('>Input<')
  expect(html).toContain('git status')
  expect(html).toContain('>Timeout</dt>')
  expect(html).toContain('aria-label="Copy command"')
  // The prompt is a mark: never read out, selected or copied.
  expect(html).toMatch(/<span aria-hidden="true"[^>]*select-none[^>]*>\$<\/span>/)
})

it('leaves a very long command plain', () => {
  colored.mockClear()
  renderToStaticMarkup(createElement(CommandBox, { command: 'x'.repeat(20_000) }))
  expect(colored).not.toHaveBeenCalled()
})

it('tints only the changed lines of a diff in what a command printed', () => {
  const html = renderToStaticMarkup(createElement(ToolPrinted, { text: '- a list\n@@ -1 +1 @@\n-old\n+new\ndone' }))
  expect(html).toContain('aria-label="Output"')
  expect(html).toContain('aria-label="Copy output"')
  expect(html.match(/data-diff="del"/g)).toHaveLength(1)
  expect(html).toMatch(/data-diff="add"[^>]*>\+new</)
  expect(html).toContain('- a list')
})
