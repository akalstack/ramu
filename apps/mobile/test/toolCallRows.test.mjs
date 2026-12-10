import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'
import { foldTurns } from '../src/runtime/turns.ts'
import { conversationRows } from '../src/runtime/toolCallRows.ts'

const tool = (id, at, isError = false) => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', title: `run ${id}`, summary: id, toolKind: 'execute', at },
  { kind: 'tool-result', toolUseId: id, summary: 'ok', isError, at },
]
const finished = [
  { kind: 'user', text: 'go', at: 1_000 },
  { kind: 'thinking', text: 'look first', at: 1_500 },
  { kind: 'text', text: 'looking', at: 2_000 },
  ...tool('a', 3_000),
  { kind: 'text', text: 'done!', at: 65_000 },
  { kind: 'result', isError: false, text: '', costUsd: null, at: 66_000 },
]
const kinds = (rows) => rows.map((row) => (row.kind === 'text' ? `text:${row.text}` : row.kind))

test('showing tool calls leaves the folded turns as they are', () => {
  const rows = foldTurns(transcript(finished), false, false)
  assert.deepEqual(conversationRows(rows, 'shown'), rows)
})

test('a finished turn keeps its summary line with nothing to open, and the replies it folded', () => {
  const rows = conversationRows(foldTurns(transcript(finished), false, false), 'hidden')
  assert.deepEqual(kinds(rows), ['user', 'summary', 'text:looking', 'text:done!'])
  assert.equal(rows[1].label, 'Ran a command · 1m 5s')
  assert.deepEqual(rows[1].items, [])
})

test('a running turn shows only its replies; the status line under the transcript says it is at work', () => {
  const running = foldTurns(transcript(finished.slice(0, 4)), true, false)
  assert.ok(running.some((row) => row.kind === 'summary' && row.running))
  assert.deepEqual(kinds(conversationRows(running, 'hidden')), ['user', 'text:looking'])
})

test('a failed call stays, since nothing else shows it', () => {
  const events = [
    { kind: 'user', text: 'go', at: 0 },
    ...tool('a', 1_000),
    ...tool('b', 2_000, true),
    { kind: 'result', isError: true, text: 'interrupted', costUsd: null, at: 5_000 },
  ]
  const rows = conversationRows(foldTurns(transcript(events), false, false), 'hidden')
  assert.deepEqual(kinds(rows), ['user', 'summary', 'tool'])
  assert.equal(rows[1].label, 'Stopped after 5s')
  assert.equal(rows[2].status, 'failed')
})

test('a steered turn keeps one summary line: "Continued for" is its work too', () => {
  const rows = conversationRows(
    foldTurns(
      transcript([
        { kind: 'user', text: 'go', at: 1_000 },
        ...tool('a', 2_000),
        { kind: 'user', text: 'also add tests', steered: true, at: 10_000 },
        ...tool('b', 20_000),
        { kind: 'text', text: 'done!', at: 40_000 },
        { kind: 'result', isError: false, text: '', costUsd: null, at: 41_000 },
        { kind: 'user', text: 'thanks', at: 50_000 },
        ...tool('c', 51_000),
        { kind: 'text', text: 'ok', at: 52_000 },
        { kind: 'result', isError: false, text: '', costUsd: null, at: 53_000 },
      ]),
      false,
      false,
    ),
    'hidden',
  )
  assert.deepEqual(
    rows.map((row) => (row.kind === 'user' ? `user:${row.text}` : row.kind === 'summary' ? row.label : row.kind)),
    ['user:go', 'Ran 2 commands · 40s', 'user:also add tests', 'text', 'user:thanks', 'Ran a command · 3s', 'text'],
  )
})
