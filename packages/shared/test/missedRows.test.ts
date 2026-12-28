import { expect, it } from 'vitest'
import { behindHost, missedRowsLine } from '../src/chat/missedRows'
import type { AgentEvent } from '../src/types'

it('is behind a host with a newer row or more of the newest reply', () => {
  const rows = new Map([[4, { event: { kind: 'text', text: 'Half' } as AgentEvent }]])
  expect(behindHost(rows, 4, { seq: 5 })).toBe(true)
  expect(behindHost(rows, 4, { seq: 4, reply: { seq: 4, length: 9 } })).toBe(true)
  expect(behindHost(rows, 4, { seq: 4, reply: { seq: 4, length: 4 } })).toBe(false)
  // Ahead of the answer: rows came while it was on its way.
  expect(behindHost(rows, 6, { seq: 5 })).toBe(false)
  // Folded into earlier work here.
  expect(behindHost(rows, 4, { seq: 4, reply: { seq: 2, length: 9 } })).toBe(false)
})

it('writes a log line with no text of a conversation', () => {
  expect(missedRowsLine(['mini', 's:1', 'gap', 2])).toBe(
    'A conversation was behind its host and was read again: 2 rows, session s:1 on mini (gap).',
  )
  expect(missedRowsLine(['a b\nc', 7, 'my secret words', 'x'])).toBe(
    'A conversation was behind its host and was read again: 0 rows, session ? on abc (unknown).',
  )
})
