import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

// The tabs share Needs you's tab look; the rest of that module reads hosts, which a test has none of.
vi.mock('../src/workspace/computers', () => ({ StatusDot: () => null, statusText: () => '' }))
vi.mock('../src/Menu', () => ({ timeAgo: () => '' }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => {} }))
import { TopicTabsList, topicTitleFrom } from '../src/ramu/TopicTabsList'

const topics = [
  { id: 'billing', title: 'Billing revamp' },
  { id: 'team', title: 'Team' },
]

it('shows Ramu and each topic as tabs with what needs the person from each', () => {
  const html = renderToStaticMarkup(
    createElement(TopicTabsList, {
      topics,
      counts: { main: 2, topics: { billing: 1 } },
      value: 'billing',
      onValueChange: () => {},
    }),
  )
  const tabs = [...html.matchAll(/role="tab"[^>]*>(.*?)<\/button>/g)].map((match) =>
    match[1]!
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
  expect(tabs).toEqual(['Ramu 2', 'Billing revamp 1', 'Team'])
  expect(html).toMatch(/aria-selected="true"[^>]*>Billing revamp/)
})

it('adds no row while there are no topics', () => {
  const html = renderToStaticMarkup(
    createElement(TopicTabsList, { topics: [], counts: { main: 3, topics: {} }, value: null, onValueChange: () => {} }),
  )
  expect(html).toBe('')
})

it('names a topic from the start of a message', () => {
  expect(topicTitleFrom('  billing   revamp: the invoice PDFs and refunds flow next week')).toBe(
    'Billing revamp: the invoice PDFs',
  )
})
