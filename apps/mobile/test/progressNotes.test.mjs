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
const { hiddenLine } = await import('../src/runtime/openFolds.ts')
const { rowGaps } = await import('../src/runtime/eventRows.ts')
const { replyFooters } = await import('../src/runtime/replyFooters.ts')

// The notes an agent writes between its calls, drawn on the phone as the desktop draws them.

const words = (rows) =>
  rows.flatMap((row) => {
    if (row.kind === 'summary') return [`[${row.label}]`]
    if (row.kind === 'text') return [`${row.quiet ? '~' : ''}${row.text}`]
    if (row.kind === 'user') return [row.text]
    if (row.kind === 'tool') return [`#${row.id}`]
    if (row.kind === 'tools') return [`#${row.tools.map((tool) => tool.id).join(',')}`]
    return []
  })
const seqs = (events) => events.map((_, index) => index + 1)
const rowsOf = (events, state, held, hidden) =>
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
    hidden,
  )

for (const { name, events, state, shown, hidden, opened } of NOTES_CASES)
  test(name, () => {
    const rows = rowsOf(events, state)
    const source = transcript(events, seqs(events))
    assert.deepEqual(words(rows), shown)
    const folded = rowsOf(events, state, undefined, true)
    assert.deepEqual(words(conversationRows(folded, 'hidden', source)), hidden)
    if (!opened) return
    const line = (row) => row.kind === 'summary'
    const [first] = source
    const open = conversationRows(folded, 'hidden', source, (id) => id === hiddenLine(first.id))
    assert.deepEqual(words(open), opened.beside)
    assert.deepEqual(words(open.find(line).items), opened.line)
  })

const events = (name) => NOTES_CASES.find((entry) => entry.name.includes(name)).events

test('nothing folds in the turn the reader scrolled up in, until they are back at the end', () => {
  const long = events('long running')
  const before = rowsOf(long.slice(0, 1 + 3 * 5), 'running')
  const held = [{ turn: before[0].id, ...openStep(before) }]
  assert.deepEqual(words(before).slice(0, 4), ['Go', '[Working]', '[4 earlier steps]', 'Note 3'])
  // Another note, then the end of the turn: the steps on screen are the same rows.
  const more = rowsOf(long, 'running', held)
  assert.deepEqual(words(more).slice(0, 4), words(before).slice(0, 4))
  const ended = rowsOf(events('finished turn'), 'idle', held)
  assert.deepEqual(
    ended.slice(2, 8).map((row) => row.id),
    before.slice(2, 8).map((row) => row.id),
  )
  assert.equal(ended[1].label, 'Worked for 1m 11s')
  assert.deepEqual(words(rowsOf(events('finished turn'), 'idle')), ['Go', '[Worked for 1m 11s]', 'Done.'])
})

test('a note stays the same row when the next one begins, and as an opened step of a finished turn', () => {
  const running = events('full text colour')
  const items = transcript(running, seqs(running))
  const before = foldTurns(items.slice(0, 3), true, false)
  const after = foldTurns(items, true, false)
  assert.equal(after[2], before[2])
  // Close to the step under it in both, so the note does not move.
  assert.ok(rowGaps(before, before).get(before[2].id) <= 8)
  assert.ok(rowGaps(after, after).get(before[2].id) <= 8)
  const folded = rowsOf(events('finished turn'), 'idle').find((row) => row.kind === 'summary').items
  assert.deepEqual(words(folded).slice(0, 2), ['Note 1', '#c1'])
  // The note a turn was cut off on is one row each time, so the list does not draw it again.
  const stopped = events('stopped turn folds')
  const cut = transcript(stopped, seqs(stopped))
  const draw = () => foldTurns(cut, false, false, undefined, undefined, false, 'stopped').find((row) => row.quiet)
  assert.ok(draw())
  assert.equal(draw(), draw())
})

test('only an answer offers its time and Copy, never the note a turn stopped on', () => {
  const stopped = rowsOf(events('stopped turn folds'), 'stopped')
  assert.equal(replyFooters(stopped, stopped, false).size, 0)
  const done = rowsOf(events('finished turn'), 'idle')
  assert.deepEqual([...replyFooters(done, done, false).keys()], [done.at(-1).id])
})

test('a finished turn is not spaced as one at work', () => {
  const rows = rowsOf(events('finished turn'), 'idle')
  assert.ok([...rowGaps(rows, rows).values()].every((gap) => gap === 16))
})
