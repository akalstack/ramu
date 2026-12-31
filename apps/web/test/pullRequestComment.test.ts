// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PullRequestFile } from '@ramu/shared/types'

vi.hoisted(() => {
  const bridge = { on: () => () => {}, invoke: async () => null }
  Object.assign(window, { ramu: bridge })
})
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: vi.fn() }),
  useHostConnection: () => ({ offline: false }),
}))
import { wrapsAtFirst } from '@ramu/shared/pullRequests'
import { FileDiff } from '../src/git/PullRequestFiles'

afterEach(cleanup)
const fileOf = (patch: string) =>
  ({ path: 'a.txt', status: 'modified', additions: 1, deletions: 0, patch }) as unknown as PullRequestFile
const show = (file: PullRequestFile, keptAs: string, { wrap = false } = {}) =>
  render(
    createElement(FileDiff, {
      file,
      keptAs,
      threads: [],
      pending: [],
      canComment: true,
      wrap,
      highlight: '',
      onWrite: async () => true,
      onAdd: vi.fn(),
      onRemove: vi.fn(),
    }),
  )
const text = () => (screen.queryByRole('textbox') as HTMLTextAreaElement | null)?.value ?? null

it('keeps an unfinished line comment with its pull request while another one is shown', () => {
  const file = fileOf('@@ -1,2 +1,3 @@\n one\n+two\n three')
  show(file, 'first:a.txt')
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Comment on line 2' }), { button: 0 })
  fireEvent.pointerUp(window)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Why two?' } })
  cleanup()
  show(file, 'second:a.txt')
  expect(text()).toBeNull()
  cleanup()
  show(file, 'first:a.txt')
  expect(text()).toBe('Why two?')
  cleanup()
  // A newer commit moved the line while it was away.
  show(fileOf('@@ -1,2 +1,4 @@\n+zero\n one\n+two\n three'), 'first:a.txt')
  expect(text()).toBe('Why two?')
  const form = screen.getByRole('textbox').closest('tr')!
  expect(form.previousElementSibling?.getAttribute('data-new-line')).toBe('3')
})

it('gives the numbers and signs a width of their own, and keeps them in view only while lines run on sideways', () => {
  const file = fileOf(`@@ -98,2 +98,3 @@\n one\n+${'x'.repeat(5000)}\n three`)
  for (const wrap of [false, true]) {
    show(file, 'wide', { wrap })
    const table = screen.getByRole('table')
    // Set in pixels for three digits: a share of the table would grow with its longest line.
    expect([...table.querySelectorAll('col')].map((col) => col.style.width)).toEqual(['45px', '45px', '28px', ''])
    expect(table.innerHTML).not.toMatch(/w-\[\d+%\]/)
    const cells = [...table.querySelector('[data-new-line="99"]')!.children] as HTMLElement[]
    expect(cells.map((cell) => cell.textContent)).toEqual(['', '99', '+', 'x'.repeat(5000)])
    expect(cells.map((cell) => cell.className.includes('sticky'))).toEqual([!wrap, !wrap, !wrap, false])
    expect(cells.map((cell) => cell.style.left)).toEqual(wrap ? ['', '', '', ''] : ['', '45px', '90px', ''])
    cleanup()
  }
})

it('wraps prose at first and code only when asked', () => {
  expect(['AGENTS.md', 'docs/a.mdx', 'notes.txt'].map(wrapsAtFirst)).toEqual([true, true, true])
  expect(['a.ts', 'md', 'data.json', 'md.ts'].map(wrapsAtFirst)).toEqual([false, false, false, false])
})
