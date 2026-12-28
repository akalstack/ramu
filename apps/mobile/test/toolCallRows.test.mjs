import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared and runtime modules import their siblings without an extension, as the app's bundler resolves them.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { transcript } = await import('../src/runtime/transcript.ts')
const { foldTurns } = await import('../src/runtime/turns.ts')
const { conversationRows } = await import('../src/runtime/toolCallRows.ts')
const { findInRows } = await import('../src/runtime/chatFind.ts')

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

test('a finished turn folds its earlier notes under the summary line; only the answer shows after it', () => {
  const rows = conversationRows(foldTurns(transcript(finished), false, false), 'hidden')
  assert.deepEqual(kinds(rows), ['user', 'summary', 'text:done!'])
  assert.equal(rows[1].label, 'Worked for 1m 5s')
  assert.deepEqual(kinds(rows[1].items), ['thinking', 'text:looking', 'tool'])
})

test('a note that asks the person something stays visible outside the fold', () => {
  const events = finished.flatMap((event) =>
    event.text === 'looking' ? [{ ...event, text: 'Which branch should I use?' }] : [event],
  )
  const rows = conversationRows(foldTurns(transcript(events), false, false), 'hidden')
  assert.deepEqual(kinds(rows), ['user', 'summary', 'text:Which branch should I use?', 'text:done!'])
  assert.deepEqual(kinds(rows[1].items), ['thinking', 'tool'])
})

test('a turn with no calls has nothing to fold', () => {
  const events = [
    { kind: 'user', text: 'hi', at: 1_000 },
    { kind: 'text', text: 'one', at: 2_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 3_000 },
  ]
  assert.deepEqual(kinds(conversationRows(foldTurns(transcript(events), false, false), 'hidden')), ['user', 'text:one'])
})

test('a running turn shows its replies under its working line', () => {
  const running = foldTurns(transcript(finished.slice(0, 4)), true, false)
  assert.ok(running.some((row) => row.kind === 'summary' && row.running))
  assert.deepEqual(kinds(conversationRows(running, 'hidden')), ['user', 'summary', 'text:looking'])
})

test('a failed call goes with the rest of the work; how the turn ended stays', () => {
  const events = [
    { kind: 'user', text: 'go', at: 0 },
    ...tool('a', 1_000),
    ...tool('b', 2_000, true),
    { kind: 'result', isError: true, text: 'interrupted', costUsd: null, at: 5_000 },
  ]
  const rows = conversationRows(foldTurns(transcript(events), false, false), 'hidden')
  assert.deepEqual(kinds(rows), ['user', 'summary'])
  assert.equal(rows[1].label, 'Stopped after 5s')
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
    ['user:go', 'Worked for 40s', 'user:also add tests', 'text', 'user:thanks', 'Worked for 3s', 'text'],
  )
})

test('Find reaches a hidden step and names the line that opens to it', () => {
  const items = transcript(finished)
  const rows = conversationRows(foldTurns(items, false, false), 'hidden', items)
  const [match, ...more] = findInRows(rows, 'run a')
  assert.deepEqual(more, [])
  assert.equal(match.index, 1)
  assert.deepEqual(match.folds, [`summary:${rows[1].id}`])
})
