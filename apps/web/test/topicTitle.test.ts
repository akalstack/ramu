import { expect, it } from 'vitest'
import { topicTitleFrom } from '../src/ramu/topicTitle'

it('names a topic from the start of a message', () => {
  expect(topicTitleFrom('  billing   revamp: the invoice PDFs and refunds flow next week')).toBe(
    'Billing revamp: the invoice PDFs',
  )
})
