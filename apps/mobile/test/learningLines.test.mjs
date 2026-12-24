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
const { learningCounts, learningLineText, undoneText, withLearningLines } =
  await import('../src/runtime/learningLines.ts')

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]))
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

test('counts name only what a review touches, with singular and plural', () => {
  assert.equal(learningCounts({ notes: 2, newSkills: 1, updatedSkills: 0 }, say), '2 notes · 1 new skill')
  assert.equal(learningCounts({ notes: 1, newSkills: 0, updatedSkills: 3 }, say), '1 note · 3 updated skills')
})

test('each review state reads as one line', () => {
  const saved = { notes: 1, newSkills: 0, updatedSkills: 0 }
  const waiting = { notes: 0, newSkills: 1, updatedSkills: 0 }
  const none = { notes: 0, newSkills: 0, updatedSkills: 0 }
  assert.equal(learningLineText({ state: 'saved', saved, waiting: none }, say), 'Learned 1 note')
  assert.equal(learningLineText({ state: 'proposed', saved: none, waiting }, say), 'Ramu can save 1 new skill')
  assert.equal(learningLineText({ state: 'undone', saved, waiting: none }, say), 'Learning undone')
})

test('Undo says how many items it left because they changed since', () => {
  assert.equal(undoneText(0, say), 'Undone')
  assert.equal(undoneText(1, say), 'Undone. 1 item changed since, so it was kept.')
  assert.equal(undoneText(2, say), 'Undone. 2 items changed since, so they were kept.')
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
  const placed = withLearningLines(foldTurns(items, false, false), jobs, 's', false, items)
  assert.deepEqual(
    placed.map((row) => (row.kind === 'learning' ? row.id : row.kind)),
    ['user', 'text', 'learning-a', 'user', 'text', 'learning-b'],
  )
})

test('reviews with nothing to show, such as a running one, add no line', () => {
  const items = transcript([{ kind: 'user', text: 'one', at: 1 }], [1])
  const rows = foldTurns(items, false, false)
  const running = [job('r', 1, { status: 'running', changes: undefined })]
  assert.equal(withLearningLines(rows, running, 's', false, items), rows)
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
  return withLearningLines(rows, jobs, 's', working, items).map((row) =>
    row.kind === 'learning' ? row.id : row.kind === 'text' || row.kind === 'user' ? row.text : row.kind,
  )
}

test('reviews of a conversation that was cleared never gather at its end', () => {
  const stale = [job('x', 800), job('y', 812), job('z', 830), job('cut', -4)]
  assert.deepEqual(place(turn(1, 'one'), [1, 2, 3], stale), ['one', 're one'])
})

test('a review stays where it is as later messages arrive and stream, and with only later history read', () => {
  const events = [...turn(1, 'one'), ...turn(HOUR, 'two')]
  const learned = [job('a', 3)]
  assert.deepEqual(place(events, [1, 2, 3, 4, 5, 6], learned), ['one', 're one', 'learning-a', 'two', 're two'])
  const streaming = place(events.slice(0, 5), [1, 2, 3, 4, 5], learned, { live: true })
  assert.deepEqual(streaming.slice(0, 4), ['one', 're one', 'learning-a', 'two'])
  assert.ok(!place(events.slice(3), [4, 5, 6], learned).includes('learning-a'))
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
  assert.equal(rows.indexOf('learning-a'), rows.indexOf('re one') + 1, rows.join(' | '))
})
