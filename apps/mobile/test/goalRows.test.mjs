import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'

const goal = JSON.stringify({
  id: 'g1',
  objective: 'Redesign the New routine form on desktop and phone. '.repeat(10),
  status: 'completed',
})

/** The row of one update_goal call, its result recorded as the server records it. */
const row = (isError, text) =>
  transcript([
    { kind: 'user', text: 'Finish up', at: 1 },
    {
      kind: 'tool-use',
      toolUseId: 't1',
      name: 'mcp__ramu__update_goal',
      summary: '{}',
      input: JSON.stringify({ status: 'completed', reason: 'All done' }),
    },
    {
      kind: 'tool-result',
      toolUseId: 't1',
      isError,
      summary: text.length > 400 ? `${text.slice(0, 400)}…` : text,
      content: [{ type: 'text', text }],
    },
  ]).find((item) => item.kind === 'tool')

test('a successful goal update with a long result never reads as refused', () => {
  const tool = row(false, goal)
  assert.equal(tool.ramu.done, 'Completed the goal')
  assert.ok(tool.ramu.subject.includes('Redesign the New routine form'))
})

test('a refused goal update reads as not updated', () => {
  assert.equal(row(true, 'Wait for the question to be answered.').ramu.done, 'Goal not updated')
})
