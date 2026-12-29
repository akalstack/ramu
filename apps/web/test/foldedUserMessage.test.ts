import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { UNFOLD_EVENT, unfoldAround } from '../src/chat/unfold'
import { Folded, FoldedText, worthFolding } from '../src/chat/FoldedText'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/ChatReferences', () => ({
  ReferenceText: ({ text }: { text: string }) => createElement('p', null, text),
}))

vi.mock('@/components/desktop-button', () => ({
  Button: ({ children }: { children: unknown }) => createElement('button', null, children as never),
}))
vi.mock('@/icons', () => ({ ChevronDown: () => null }))

const sent = (text: string) => renderToStaticMarkup(createElement(FoldedText, { text }))

it('folds a long message you sent, a sub-agent brief included, to its first lines', () => {
  const brief = ['Implement the Settings audit:', ...Array.from({ length: 30 }, (_, i) => `- item ${i}`)].join('\n')
  const html = sent(brief)
  expect(html).toContain('max-h-[12lh]')
  // All of it stays on the page, so find and quotes still reach the folded part.
  expect(html).toContain('item 29')
})

it('shows a short message whole', () => {
  expect(sent('Fix the date test')).not.toContain('max-h-[12lh]')
})

it('opens the folded message around found or quoted words', () => {
  const box = {
    parentElement: null,
    getAttribute: (name: string) => (name === 'data-folded' ? 'true' : null),
    hasAttribute: () => false,
    dispatchEvent: vi.fn(),
  }
  const words = { parentElement: box, getAttribute: () => null, hasAttribute: () => false }
  unfoldAround(words as unknown as Element)
  expect(box.dispatchEvent.mock.calls[0]?.[0].type).toBe(UNFOLD_EVENT)
  expect(() => unfoldAround(null)).not.toThrow()
})

it('keeps four lines of a message from someone else, however short its source is', () => {
  const html = renderToStaticMarkup(
    createElement(Folded, { text: 'One long line', lines: 4, children: 'One long line' }),
  )
  expect(html).toContain('max-h-[4lh]')
  // Show more waits for the measured height, so a message that fits offers nothing.
  expect(html).not.toContain('Show more')
})

it('folds only when it hides more than the control under it takes', () => {
  expect(worthFolding(12 * 20, 20, 12)).toBe(false)
  expect(worthFolding(13 * 20, 20, 12)).toBe(false)
  expect(worthFolding(14 * 20, 20, 12)).toBe(true)
  expect(worthFolding(5 * 20, 20, 4)).toBe(false)
  expect(worthFolding(6 * 20, 20, 4)).toBe(true)
})
