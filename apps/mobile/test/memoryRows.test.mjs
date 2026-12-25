import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Runtime modules import their siblings without an extension, as the app's bundler resolves them.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { transcript } = await import('../src/runtime/transcript.ts')
const { foldTurns } = await import('../src/runtime/turns.ts')
const { withMemoryRows } = await import('../src/runtime/memoryRows.ts')

const job = (id, seq, extra = {}) => ({
  id,
  sessionId: 's',
  projectId: null,
  seq,
  status: 'applied',
  createdAt: seq,
  error: null,
  proposal: null,
  changes: { memories: [{ id: 'm', title: 'Note', action: 'added', updatedAt: 1 }], skills: [] },
  ...extra,
})

test('a review sits under the turn it learned from, before the next message', () => {
  const events = [
    { kind: 'user', text: 'one', at: 1 },
    { kind: 'text', text: 'first', at: 2 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 3 },
    { kind: 'user', text: 'two', at: 4 },
    { kind: 'text', text: 'second', at: 5 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 6 },
  ]
  const items = transcript(events, [1, 2, 3, 4, 5, 6])
  const jobs = [job('b', 6), job('a', 3), job('other', 3, { sessionId: 'x' })]
  const placed = withMemoryRows(foldTurns(items, false, false), jobs, 's', false, items)
  assert.deepEqual(
    placed.map((row) => (row.kind === 'memory' ? row.id : row.kind)),
    ['user', 'text', 'learned-a', 'user', 'text', 'learned-b'],
  )
})

test('reviews with nothing to show, such as a running one, add no line', () => {
  const items = transcript([{ kind: 'user', text: 'one', at: 1 }], [1])
  const rows = foldTurns(items, false, false)
  const running = [job('r', 1, { status: 'running', changes: undefined })]
  assert.equal(withMemoryRows(rows, running, 's', false, items), rows)
})

const turn = (at, text) => [
  { kind: 'user', text, at },
  { kind: 'text', text: `re ${text}`, at: at + 1 },
  { kind: 'result', isError: false, text: '', costUsd: null, at: at + 2 },
]
const HOUR = 3_600_000
const place = (events, seqs, jobs, { live = false, working = live } = {}) => {
  const items = transcript(events, seqs)
  const rows = foldTurns(items, live, false)
  return withMemoryRows(rows, jobs, 's', working, items).map((row) =>
    row.kind === 'memory' || row.kind === 'learning'
      ? row.id
      : row.kind === 'text' || row.kind === 'user'
        ? row.text
        : row.kind,
  )
}

test('reviews of a conversation that was cleared never gather at its end', () => {
  const stale = [job('x', 800), job('y', 812), job('z', 830), job('cut', -4)]
  assert.deepEqual(place(turn(1, 'one'), [1, 2, 3], stale), ['one', 're one'])
})

test('a review stays where it is as later messages arrive and stream, and with only later history read', () => {
  const events = [...turn(1, 'one'), ...turn(HOUR, 'two')]
  const learned = [job('a', 3)]
  assert.deepEqual(place(events, [1, 2, 3, 4, 5, 6], learned), ['one', 're one', 'learned-a', 'two', 're two'])
  const streaming = place(events.slice(0, 5), [1, 2, 3, 4, 5], learned, { live: true })
  assert.deepEqual(streaming.slice(0, 4), ['one', 're one', 'learned-a', 'two'])
  assert.ok(!place(events.slice(3), [4, 5, 6], learned).includes('learned-a'))
})

test('a review stays above work that no message of the person started', () => {
  const report = 'Agent "Scout" finished:\n\nAll good'
  const events = [
    ...turn(1, 'one'),
    { kind: 'goal', goal: null, at: HOUR - 1 },
    { kind: 'text', text: 'later work', at: HOUR },
    { kind: 'text', text: 'more', at: HOUR + 1 },
    { kind: 'result', isError: false, text: report, costUsd: null, at: HOUR + 2 },
  ]
  const rows = place(events, [1, 2, 3, 4, 5, 6, 7], [job('a', 3)])
  assert.equal(rows.indexOf('learned-a'), rows.indexOf('re one') + 1, rows.join(' | '))
})

const saving = (at, id, seqTitle) => [
  { kind: 'tool-use', toolUseId: id, name: 'mcp__ramu__memory_save', summary: '', input: '{}', at },
  {
    kind: 'tool-result',
    toolUseId: id,
    isError: false,
    summary: JSON.stringify({ action: 'added', memory: { id, title: seqTitle } }),
    at: at + 1,
  },
]
const memoryRowsOf = (events, seqs, jobs, working = false) => {
  const items = transcript(events, seqs)
  return withMemoryRows(foldTurns(items, working, false), jobs, 's', working, items)
}
const noted = [
  { kind: 'user', text: 'one', at: 1 },
  ...saving(2, 'n1', 'Use pnpm'),
  { kind: 'text', text: 're one', at: 4 },
  { kind: 'result', isError: false, text: '', costUsd: null, at: 5 },
]

test('what a turn saved and what was learned from it share one row, and it stays above the next message', () => {
  const rows = memoryRowsOf(
    [...noted, ...turn(HOUR, 'two')],
    [1, 2, 3, 4, 5, 6, 7, 8],
    [job('fix', 2, { inUse: true }), job('review', 5)],
  )
  const at = rows.findIndex((row) => row.kind === 'memory')
  assert.equal(rows.filter((row) => row.kind === 'memory').length, 1)
  assert.deepEqual(
    rows[at].saved.map((note) => note.title),
    ['Use pnpm'],
  )
  assert.deepEqual(
    rows[at].learned.map((one) => one.id),
    ['fix', 'review'],
  )
  assert.equal(rows[at].request, 'one')
  assert.equal(rows[at + 1].text, 'two')
})

test('a turn the agent carried on by itself still ends in one row, once it is done', () => {
  const events = [
    ...noted,
    { kind: 'user', text: 'commands ended', from: { kind: 'ramu', continues: true }, at: 6 },
    ...saving(7, 'n2', 'Build on the drive'),
    { kind: 'text', text: 'done', at: 9 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 10 },
  ]
  const seqs = events.map((_, at) => at + 1)
  const rows = memoryRowsOf(events, seqs, [])
  assert.equal(rows.filter((row) => row.kind === 'memory').length, 1)
  assert.deepEqual(
    rows.at(-1).saved.map((note) => note.id),
    ['n1', 'n2'],
  )
  assert.ok(!memoryRowsOf(events, seqs, [], true).some((row) => row.kind === 'memory'))
  // Folded again with nothing new, the row is the same object, so the screen does not draw it again.
  const items = transcript(events, seqs)
  const again = () => withMemoryRows(foldTurns(items, false, false), [], 's', false, items).at(-1)
  assert.equal(again(), again())
})

test('a review that waits for the person is a row of its own under the memory row', () => {
  const proposal = JSON.stringify({ memories: [], skills: [{ name: 'Release' }], archive: [] })
  const rows = memoryRowsOf(
    noted,
    [1, 2, 3, 4, 5],
    [job('ask', 5, { status: 'pending', changes: undefined, proposal })],
  )
  assert.deepEqual(
    rows.slice(-2).map((row) => row.kind),
    ['memory', 'learning'],
  )
  assert.ok(!rows.at(-2).learned?.length)
})
