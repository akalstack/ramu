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
    const open = conversationRows(folded, 'hidden', source, folded.find(line).id)
    assert.deepEqual(words(open), opened.beside)
    assert.deepEqual(words(open.find(line).items), opened.line)
  })

const events = (name) => NOTES_CASES.find((entry) => entry.name.includes(name)).events

test('nothing folds in the turn the reader scrolled up in, until they are back at the end', () => {
  const long = events('long running')
  const before = rowsOf(long.slice(0, 1 + 3 * 5), 'running')
  const held = [{ turn: before[0].id, ...openStep(before) }]
  assert.deepEqual(words(before).slice(0, 4), ['Go', '[Working]', '[4 earlier steps]', '~Note 3'])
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

test('a note becoming quiet changes neither its row nor the gaps', () => {
  const running = events('running turn quiets')
  const one = rowsOf(running.slice(0, 4), 'running')
  const two = rowsOf(running.slice(0, 5), 'running')
  assert.deepEqual(words(one).slice(2), ['Note 1', '#c1'])
  assert.deepEqual(words(two).slice(2), ['~Note 1', '#c1', 'Note 2'])
  assert.equal(one[2].id, two[2].id)
  assert.ok(stepRows(one).includes(one[2].id))
  assert.ok(stepRows(two).includes(two[2].id))
  // The same note is the same row each time, so the list does not draw it again.
  const items = transcript(running, seqs(running))
  const draw = () => foldTurns(items, true, false).find((row) => row.quiet)
  assert.equal(draw(), draw())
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
