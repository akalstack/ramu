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
const { NOTES_CASES } = await import('../../../packages/shared/test/fixtures/progressNotes.ts')
const { transcript } = await import('../src/runtime/transcript.ts')
const { foldTurns, openStep } = await import('../src/runtime/turns.ts')
const { conversationRows } = await import('../src/runtime/toolCallRows.ts')
const { stepRows } = await import('../src/runtime/eventRows.ts')
const { findInRows } = await import('../src/runtime/chatFind.ts')
const { quoteRow } = await import('../src/runtime/quoteRow.ts')
const { replyFooters } = await import('../src/runtime/replyFooters.ts')

// The notes an agent writes between its calls, drawn on the phone as the desktop draws them.

const words = (rows) =>
  rows.flatMap((row) => {
    if (row.kind === 'summary') return [`[${row.label}]`]
    if (row.kind === 'text') return [`${row.quiet ? '~' : ''}${row.text}`]
    if (row.kind === 'user') return [row.text]
    if (row.kind === 'tool') return [`#${row.id}`]
    if (row.kind === 'tools')
      return [`#${row.entries.map((entry) => (entry.kind === 'text' ? `>${entry.text}` : entry.id)).join(',')}`]
    return []
  })
const seqs = (events) => events.map((_, index) => index + 1)
const rowsOf = (events, state, held, display) =>
  foldTurns(
    transcript(events, seqs(events)),
    state === 'running',
    false,
    undefined,
    undefined,
    false,
    state,
    held,
    false,
    display,
  )

for (const { name, events, state, shown, hidden } of NOTES_CASES)
  test(name, () => {
    assert.deepEqual(words(rowsOf(events, state)), shown)
    assert.deepEqual(words(conversationRows(rowsOf(events, state, undefined, 'hidden'), 'hidden')), hidden)
  })

const events = (name) => NOTES_CASES.find((entry) => entry.name.includes(name)).events

test('nothing becomes a row in the turn the reader scrolled up in, until they are back at the end', () => {
  const long = events('long running')
  const before = rowsOf(long.slice(0, 1 + 3 * 2 + 1), 'running')
  const held = [{ turn: before[0].id, ...openStep(before) }]
  assert.deepEqual(words(before), ['Go', '[Working]', '#>Note 1,c1,>Note 2,c2', 'Note 3'])
  // Its call comes, then another note, then the end of the turn: the steps on screen are the same rows.
  const more = rowsOf(long.slice(0, 1 + 3 * 3 + 1), 'running', held)
  assert.deepEqual(words(more), ['Go', '[Working]', '#>Note 1,c1,>Note 2,c2', 'Note 3', '#c3', 'Note 4'])
  const ended = rowsOf(events('finished turn'), 'idle', held)
  assert.deepEqual(
    ended.slice(2, 4).map((row) => row.id),
    before.slice(2, 4).map((row) => row.id),
  )
  assert.equal(ended[1].label, 'Worked for 1m 11s')
  assert.deepEqual(words(rowsOf(events('finished turn'), 'idle')), ['Go', '[Worked for 1m 11s]', 'Done.'])
})

test('a note becomes a row in one step, and the run of work keeps its place', () => {
  const running = events('running turn makes')
  const one = rowsOf(running.slice(0, 2), 'running')
  const two = rowsOf(running.slice(0, 4), 'running')
  assert.deepEqual(words(one).slice(2), ['Note 1'])
  assert.deepEqual(words(two).slice(2), ['#>Note 1,c1'])
  assert.equal(one[2].id, two[2].id)
  // The same note is the same entry each time, so the list does not draw it again.
  const items = transcript(running, seqs(running))
  const draw = () => foldTurns(items, true, false).find((row) => row.kind === 'tools').entries[0]
  assert.equal(draw(), draw())
})

test('finished work opens straight to its notes and calls, and Find and quotes lead to them', () => {
  const rows = rowsOf(events('finished turn'), 'idle')
  const summary = rows.find((row) => row.kind === 'summary')
  assert.deepEqual(words(summary.items).slice(0, 3), ['Note 1', '#c1', 'Note 2'])
  const running = rowsOf(events('long running'), 'running')
  const [match] = findInRows(running, 'Note 5')
  assert.equal(running[match.index].kind, 'tools')
  assert.deepEqual(match.folds, ['tools:c1'])
  assert.deepEqual(quoteRow(running, 'Note 5'), {
    id: running[2].id,
    index: 2,
    folds: ['tools:c1', `said:${match.item}`],
  })
})

test('only an answer offers its time and Copy, never the note a turn stopped on', () => {
  const stopped = rowsOf(events('stopped turn folds'), 'stopped')
  assert.deepEqual(replyFooters(stopped, false), [])
  const done = rowsOf(events('finished turn'), 'idle')
  assert.deepEqual(replyFooters(done, false), [done.at(-1).id])
})

test('a finished turn is not spaced as one at work', () => {
  assert.deepEqual(stepRows(rowsOf(events('finished turn'), 'idle')), [])
})
