import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const chips = vi.hoisted(() => ({ given: [] as { chip: { label: string }; onFind?: (quote: string) => void }[] }))
vi.mock('../src/composer/ComposerInput', () => ({
  InlineChip: (props: (typeof chips.given)[number]) => {
    chips.given.push(props)
    return createElement('button', null, props.chip.label)
  },
}))
vi.mock('../src/chat/ChatMarkdown', () => ({ chatMarkdownComponents: {} }))
vi.mock('../src/chat/MarkdownText', async () => {
  const { default: Markdown } = await import('react-markdown')
  return { MarkdownText: ({ className: _class, ...props }: Record<string, unknown>) => createElement(Markdown, props) }
})
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {} }))
vi.mock('../src/workspace/useOpenFileLink', () => ({ useOpenFileLink: () => vi.fn(), useOpenFileMatch: () => vi.fn() }))
vi.mock('../src/workspace/useFileLinkCheck', () => ({ useFileLinkCheck: () => 'unchecked' }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
import { QuotedText, ReferenceText, ShowQuote } from '../src/chat/ChatReferences'

const text = '> The passage\n> in full\n\nAbout this'
const draw = (wrap: (message: ReactNode) => ReactNode = (message) => message) =>
  renderToStaticMarkup(createElement('div', null, wrap(createElement(ReferenceText, { text }))))
beforeEach(() => void chips.given.splice(0))

it('draws a sent quote as the message box does, marked so a search can leave it out', () => {
  const html = draw()
  expect(html).toContain('data-sent-quote')
  expect(html).toContain('About this')
  expect(chips.given[0]).toMatchObject({ chip: { kind: 'quote', label: 'The passage\nin full' } })
  // Nowhere to look, and a sent quote cannot be removed.
  expect(chips.given[0]!.onFind).toBeUndefined()
  expect(chips.given[0]).not.toHaveProperty('onRemove')
})

it('leads a sent quote back to where it was said', () => {
  const show = vi.fn()
  draw((message) => createElement(ShowQuote.Provider, { value: show }, message))
  chips.given[0]!.onFind!('The passage\nin full')
  expect(show).toHaveBeenCalledWith('The passage\nin full', null)
})

it('keeps what was written after a quote beside it, as the message box shows it', () => {
  const html = draw()
  // The gap after it is the chip's own margin, so it is the same whether or not a space was typed.
  expect(html).toMatch(/<p><span data-sent-quote="">[\s\S]*?<\/span>About this<\/p>/)
})

it('draws a quote the same whether or not a space was typed after it', () => {
  const spaced = renderToStaticMarkup(
    createElement('div', null, createElement(ReferenceText, { text: '> The passage\n> in full\n\n About this' })),
  )
  expect(spaced).toBe(draw())
})

it('draws the message someone answers in a chat app as a chip beside their words, never as formatting', () => {
  const quote = 'Ramu: [Image] **Done** [here](https://a.test)'
  const html = renderToStaticMarkup(createElement(QuotedText, { quote, text: 'Is this *green*, @budi?' }))
  expect(chips.given).toHaveLength(1)
  expect(chips.given[0]).toMatchObject({ chip: { kind: 'quote', label: quote } })
  expect(html).toContain(`>${quote}</button></span>Is this <em>green</em>, @budi?</p>`)
})
