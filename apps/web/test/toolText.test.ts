// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { CommandBox, ToolAsked, ToolPrinted } from '../src/chat/ToolText'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const colored = vi.hoisted(() => vi.fn<(source: string) => string[] | null>(() => null))
vi.mock('../src/editor/colorize', () => ({ useColorizedLines: colored }))

afterEach(cleanup)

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
  // Closed it colours its short start alone, and opened whole it is left plain.
  render(createElement(CommandBox, { command: 'x'.repeat(20_000) }))
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
  expect(colored).toHaveBeenCalled()
  expect(colored.mock.calls.every(([source]) => source.length < 1_000)).toBe(true)
})

it('tints only the changed lines of a diff in what a command printed', () => {
  const html = renderToStaticMarkup(createElement(ToolPrinted, { text: '- a list\n@@ -1 +1 @@\n-old\n+new\ndone' }))
  expect(html).toContain('aria-label="Output"')
  expect(html).toContain('aria-label="Copy output"')
  expect(html.match(/data-diff="del"/g)).toHaveLength(1)
  expect(html).toMatch(/data-diff="add"[^>]*>\+new</)
  expect(html).toContain('- a list')
})

it('cuts a long part to its start with one control for the rest, and keeps its lines', () => {
  const text = Array.from({ length: 70 }, (_, at) => `line ${at + 1}`).join('\n')
  render(createElement(ToolPrinted, { text }))
  const printed = () => document.querySelector('.tool-printed')!
  expect(printed().textContent).toMatch(/^line 1\n[^]*line 12$/)
  expect(printed().className).toContain('whitespace-pre ')
  fireEvent.click(screen.getByRole('button', { name: 'Show all {0} lines' }))
  expect(printed().textContent).toBe(text)
  fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
  expect(printed().textContent).not.toContain('line 13')
  cleanup()
  render(createElement(ToolPrinted, { text: 'short' }))
  expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull()
})

it('shows how a failure ended first, in the error colour', () => {
  const log = ['Exit code 1', ...Array.from({ length: 40 }, (_, at) => `step ${at}`), 'boom'].join('\n')
  render(createElement(ToolPrinted, { text: log, failed: true }))
  const printed = document.querySelector('.tool-printed')!
  expect(printed.className).toContain('text-bad')
  expect(printed.textContent).toMatch(/^Exit code 1\n[^]*boom$/)
  expect(printed.textContent).not.toContain('step 0\n')
})
