import { expect, it } from 'vitest'
import type { Aside } from '../src/types'
import { asideMark } from '../src/chat/asideMark'

const aside = (answers: number[]): Aside => ({
  id: 'a',
  sessionId: 's',
  quote: '',
  quoteFrom: 'assistant',
  createdAt: 1,
  messages: [
    { id: 'q', role: 'user', text: 'Why?', at: 2 },
    ...answers.map((at, index) => ({ id: `r${index}`, role: 'assistant' as const, text: 'Because', at })),
  ],
})

it('marks a thread with an aside, and an answer that came after the aside was last open as unread', () => {
  expect(asideMark([], 0)).toBeNull()
  expect(asideMark([aside([])], 0)).toBe('present')
  expect(asideMark([aside([10])], 5)).toBe('unread')
  expect(asideMark([aside([10])], 10)).toBe('present')
})
