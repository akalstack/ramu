import { expect, it } from 'vitest'
import { quoteSource, withoutQuotes } from '../src/chat/quoteSource'

it('finds the newest message a quote came from, whatever Markdown and line breaks the source used', () => {
  const messages = [
    { id: 'a', text: 'Run **pnpm build** first.\nThen the smoke test.' },
    { id: 'b', text: 'Something else entirely.' },
    { id: 'c', text: 'Later: run pnpm build first, then smoke.' },
  ]
  expect(quoteSource(messages, '> Run pnpm build first. Then the smoke test.')?.id).toBe('a')
  expect(quoteSource(messages, 'run pnpm build first')?.id).toBe('c')
  expect(quoteSource(messages, 'not said anywhere')).toBeNull()
  expect(quoteSource(messages, '   ')).toBeNull()
})

it('leaves what a message quotes out of it, and keeps the rest as written', () => {
  expect(withoutQuotes('> Run the tests\n> twice\n\nDo this first')).toBe('Do this first')
  expect(withoutQuotes('Before\n\n> Quoted\n\nAfter, with a > b')).toBe('Before\n\nAfter, with a > b')
  expect(withoutQuotes('Nothing quoted in @src/app.ts here ')).toBe('Nothing quoted in @src/app.ts here ')
  expect(withoutQuotes('```\n> not a quote\n```\n')).toBe('```\n> not a quote\n```\n')
})

it('finds where a quote was said, not a message that quotes it', () => {
  const said = { text: 'You should **run the tests** again before merging.' }
  const quoting = { text: '> You should run the tests again before merging.\n\nOkay' }
  expect(quoteSource([said, quoting], 'You should run the tests again')).toBe(quoting)
  const messages = [said, { text: withoutQuotes(quoting.text) }]
  expect(quoteSource(messages, 'You should run the tests again')).toBe(said)
})
