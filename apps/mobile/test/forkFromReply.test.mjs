import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'

const events = [
  { kind: 'user', text: 'Add due dates' },
  { kind: 'text', text: 'Added them.' },
  { kind: 'text', text: 'Helper aside', agentId: 'helper' },
  { kind: 'text', text: 'Anything else?' },
]
const replies = (items) => items.filter((item) => item.kind === 'text').map((item) => [item.text, item.seq])

// Fork from here names the reply by its position in the thread, so only the thread's own replies carry one.
test('the thread’s own replies carry their position for Fork from here', () => {
  assert.deepEqual(replies(transcript(events, [11, 12, 13, 14])), [
    ['Added them.', 12],
    ['Anything else?', 14],
  ])
})

test('a transcript without positions offers no reply to fork from', () => {
  assert.ok(replies(transcript(events)).every(([, seq]) => seq === undefined))
})
