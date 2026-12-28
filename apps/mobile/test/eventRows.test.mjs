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
const { closeRows, followingRows, stepRows, withEventRuns } = await import('../src/runtime/eventRows.ts')
const { findInRows } = await import('../src/runtime/chatFind.ts')
const { openKeysOf } = await import('../src/runtime/openFolds.ts')

// Small event rows on the phone: which read as one row, what that row keeps as more arrive, and where a gap goes.

const note = (id, kind = 'thread-done', taskId = `task-${id}`) => ({
  kind: 'note',
  id,
  title: `Marked “Thread ${id}” done.`,
  thread: { kind, taskId, title: `Thread ${id}` },
})
const goal = (id, goalNote) => ({ kind: 'note', id, title: 'Goal', goalNote })
const text = (id) => ({ kind: 'text', id, text: 'hello' })
const start = (id, more) => ({ kind: 'threads', id, threads: [{ taskId: `task-${id}`, title: id }], ...more })
const draw = (rows) => withEventRuns(rows, rows)
const shape = (rows) => draw(rows).map((row) => (row.kind === 'events' ? [row.family, row.items.length] : row.id))

test('one event stays the row it is; two or ten back to back are one', () => {
  const one = note('a')
  assert.equal(draw([one])[0], one)
  assert.deepEqual(shape([note('a'), note('b')]), [['threads', 2]])
  assert.deepEqual(shape(Array.from({ length: 10 }, (_, at) => note(`n${at}`))), [['threads', 10]])
})

test('events arriving live grow the row already there, and news elsewhere leaves it as drawn', () => {
  const [a, b, c] = [note('a'), note('b'), note('c')]
  const single = draw([a])[0]
  const two = draw([a, b])[0]
  const three = draw([a, b, c])[0]
  assert.deepEqual([single.id, two.id, three.id], ['a', 'a', 'a'])
  assert.equal(draw([a, b, c, text('x')])[0], three)
})

test('other work between events, and other families, keep their own rows', () => {
  assert.deepEqual(
    shape([note('a'), text('x'), note('b'), note('c', 'thread-archived'), goal('g', 'paused'), goal('h', 'resumed')]),
    ['a', 'x', ['threads', 2], ['goal', 2]],
  )
  // Threads started for one request keep their own heading and combined report.
  assert.deepEqual(shape([start('a'), start('b'), start('c', { request: { id: 'r', text: 'Ship' } })]), [
    ['started', 2],
    'c',
  ])
})

test('a start after a wait is not told twice under the row that started the thread', () => {
  assert.deepEqual(shape([start('a'), note('n', 'thread-room-started', 'task-a')]), ['a'])
  assert.deepEqual(shape([note('n', 'thread-room-started', 'task-a')]), ['n'])
})

test('event rows right under each other take no gap, and a row that draws nothing leaves none', () => {
  const hidden = { kind: 'user', id: 'h', text: 'x', from: { kind: 'thread-report', taskId: 'task-a', title: 'a' } }
  const rows = [text('x'), note('n'), start('a'), hidden, goal('g', 'resumed'), text('y')]
  assert.deepEqual([...closeRows(rows, rows)].sort(), ['a', 'h', 'n'])
})

test('Find looks inside a folded run and opens it', () => {
  const [run] = draw([note('a'), note('b')])
  assert.deepEqual(
    findInRows([run], 'Thread b').map(({ id, index, folds }) => ({ id, index, folds })),
    [{ id: 'a', index: 0, folds: ['events:a'] }],
  )
  assert.deepEqual(openKeysOf(run), ['events:a'])
})

test('a message with nothing for the person draws no row and leaves no gap; one with only a file does', () => {
  const resume = {
    kind: 'user',
    id: 'r',
    text: '',
    at: 1,
    raw: '\n\n<ramu-context>\nContinue where you left off.\n</ramu-context>',
  }
  const picture = { ...resume, id: 'p', attachments: [{ id: 'f', name: 'a.png', mimeType: 'image/png' }] }
  const rows = [text('a'), resume, { ...resume, id: 'r2' }, picture, text('b')]
  assert.deepEqual([...closeRows(rows, rows)], ['r', 'r2'])
})

test('three small lines of different kinds fold into one, and what needs the person never does', () => {
  const slept = (id) => ({ kind: 'note', id, title: 'The host slept', quiet: true })
  const failed = { kind: 'note', id: 'f', title: 'Compaction failed', failed: true }
  const three = [note('a'), slept('s'), goal('g', 'resumed')]
  const [run] = draw(three)
  assert.equal(run.kind, 'updates')
  assert.deepEqual(
    run.items.map((item) => item.id),
    ['a', 's', 'g'],
  )
  assert.equal(draw(three)[0], run)
  assert.deepEqual(shape([note('a'), slept('s')]), ['a', 's'])
  assert.deepEqual(shape([note('a'), slept('s'), failed, goal('g', 'resumed')]), ['a', 's', 'f', 'g'])
  assert.deepEqual(shape([note('a'), slept('s'), goal('g', 'blocked')]), ['a', 's', 'g'])
  assert.deepEqual(findInRows([run], 'Thread a')[0].folds, ['updates:a'])
})

const opus = { provider: 'claude-code', model: 'opus', effort: 'medium', access: 'auto' }
const change = (id, previous, settings) => ({
  kind: 'note',
  id,
  title: `Changed ${id}`,
  settings,
  previous,
  divider: { kind: 'settings', settings, previous, reason: '', handoff: false },
})
const high = { ...opus, effort: 'high' }
const compacted = {
  kind: 'note',
  id: 'c',
  title: 'Compacted',
  divider: { kind: 'compaction', state: 'completed', beforeTokens: 373_000, afterTokens: 16_000 },
}

test('what happened to the thread between two messages is one divider, which small lines never fold away', () => {
  const rows = [text('x'), change('a', opus, high), compacted, note('n'), goal('g', 'resumed'), text('y')]
  assert.deepEqual(shape(rows), ['x', ['divider', 2], 'n', 'g', 'y'])
})

test('settings changed and changed back leave no divider and no gap, and what else happened stays', () => {
  const back = [change('a', opus, high), change('b', high, opus)]
  const gone = [text('x'), ...back, text('y')]
  assert.deepEqual([...closeRows(draw(gone), gone)], ['a'])
  const kept = [text('x'), back[0], compacted, back[1], text('y')]
  assert.deepEqual([...closeRows(draw(kept), kept)], [])
  // Before anything was said, the conversation simply starts on them.
  assert.deepEqual(shape([change('a', opus, high), text('x')]), ['x'])
})

test('Find reaches the words of a divider, with nothing to open', () => {
  const [run] = draw([text('x'), change('a', opus, high), compacted]).slice(1)
  assert.deepEqual(findInRows([run], 'Changed a')[0].folds, [])
})

test('messages from one sender with nothing between them share its header', () => {
  const from = { kind: 'thread-message', taskId: 'plan', title: 'Plan', detail: 'Go' }
  const told = (id, more = {}) => ({ kind: 'user', id, text: 'Go', from: { ...from, ...more } })
  const own = (id) => ({ kind: 'user', id, text: 'Go' })
  const following = (rows) => [...followingRows(rows, rows)]
  assert.deepEqual(following([told('a'), told('b'), told('c', { taskId: 'other' })]), ['b'])
  assert.deepEqual(following([told('a'), text('t'), told('b')]), [])
  assert.deepEqual(following([own('a'), own('b')]), [])
})

test('the line that folds older steps stands close to whatever follows it', () => {
  const top = { kind: 'summary', id: 'top', live: { from: 'm' }, items: [] }
  const earlier = { kind: 'summary', id: 'earlier', earlier: { open: 'x' }, items: [text('x')] }
  assert.deepEqual(stepRows([top, { kind: 'user', id: 'm', text: 'Go' }, earlier, note('n')]), ['earlier'])
})
