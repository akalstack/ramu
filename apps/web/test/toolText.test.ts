// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { CommandBox, ToolAsked, ToolPrinted } from '../src/chat/ToolText'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const colored = vi.hoisted(() => vi.fn<(source: string, language?: string) => string[] | null>(() => null))
const copy = vi.hoisted(() => vi.fn(async (_text: string) => {}))
vi.mock('../src/ipc', () => ({ copyText: copy }))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
)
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

it('shows how a failure ended first, in the same quiet colour as any output', () => {
  const log = ['Exit code 1', ...Array.from({ length: 40 }, (_, at) => `step ${at}`), 'boom'].join('\n')
  render(createElement(ToolPrinted, { text: log, failed: true }))
  const printed = document.querySelector('.tool-printed')!
  expect(printed.className).not.toContain('text-bad')
  expect(printed.textContent).toMatch(/^Exit code 1\n[^]*boom$/)
  expect(printed.textContent).not.toContain('step 0\n')
})

it('colours a script in its own language and keeps every character and line break', () => {
  colored.mockImplementation((source) =>
    source.split('\n').map((line) => `<span>${line.replace(/ /g, '\u00a0')}</span>`),
  )
  const command = "python3 - <<'E'\nprint( 1 )\nE"
  render(createElement(CommandBox, { command }))
  expect(colored.mock.calls).toContainEqual(['print( 1 )', 'py'])
  // The same text as before its colours came, so nothing moves and a selection copies the real spaces.
  expect(document.querySelector('pre')!.textContent).toBe(command)
  colored.mockReset()
  colored.mockImplementation(() => null)
})

it('colours only fields and outputs whose language is known', () => {
  colored.mockClear()
  render(
    createElement(ToolAsked, {
      tool: 'Write',
      ask: {
        fields: [
          { name: 'File path', value: 'a.py' },
          { name: 'Content', value: 'x = 1' },
          { name: 'Note', value: 'const a = 1' },
        ],
      },
    }),
  )
  expect(colored.mock.calls).toEqual([['x = 1', 'py']])
  colored.mockClear()
  render(createElement(ToolPrinted, { text: 'const a = 1' }))
  render(createElement(ToolPrinted, { text: '{"a": 1}', failed: true }))
  render(createElement(ToolPrinted, { text: '{"a": tr' }))
  expect(colored).not.toHaveBeenCalled()
  render(createElement(ToolPrinted, { text: '{"a": 1}' }))
  expect(colored).toHaveBeenCalledWith('{"a": 1}', 'json')
})

it('copies a list exactly as it was given, not as it is laid out', async () => {
  render(createElement(ToolAsked, { ask: { fields: [], text: '[\n  1\n]', source: '[1]' } }))
  fireEvent.click(screen.getByRole('button', { name: 'Copy input' }))
  await vi.waitFor(() => expect(copy).toHaveBeenCalledWith('[1]'))
})

it('keeps the check of a copy on screen for its moment, then waits for the pointer again', async () => {
  vi.useFakeTimers()
  try {
    render(createElement(CommandBox, { command: 'git status' }))
    const corner = () => screen.getByRole('button').parentElement!
    expect(corner().className).toMatch(/(^| )opacity-0( |$)/)
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }))
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy())
    expect(corner().className).not.toMatch(/(^| )opacity-0( |$)/)
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByRole('button', { name: 'Copy command' })).toBeTruthy()
    expect(corner().className).toMatch(/(^| )opacity-0( |$)/)
  } finally {
    vi.useRealTimers()
  }
})
