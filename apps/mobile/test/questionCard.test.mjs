import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') &&
    !/\.\w+$/.test(specifier) &&
    /\/(packages\/shared|mobile\/src)\//.test(context.parentURL)
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { questionCard } = await import('../src/runtime/questionCard.ts')

const started = (id, ...tasks) => ({ kind: 'threads', id, threads: tasks.map((taskId) => ({ taskId, title: taskId })) })
const asks = (id, taskId, more = {}) => ({
  kind: 'thread-question',
  id,
  taskId,
  title: taskId,
  open: true,
  requestId: `request-${id}`,
  questions: [],
  ...more,
})
const person = { kind: 'user', id: 'me', text: 'And now?', at: 4 }

test('Next finds the card that shows a question: where its thread started, or where the question arrived later', () => {
  const near = [started('start', 't'), asks('q', 't')]
  assert.deepEqual(questionCard(near, near, { taskId: 't', requestId: 'request-q' }), {
    question: 'q',
    row: 'start',
    index: 0,
    folds: [],
  })
  const far = [started('start', 't'), person, asks('q', 't')]
  assert.equal(questionCard(far, far, { taskId: 't' }).row, 'q')
})

test('a card in a group or a folded turn is reached through the row that holds it', () => {
  const items = [started('one', 'a'), started('two', 'b'), asks('q', 'b')]
  const group = { kind: 'events', id: 'one', family: 'started', items: items.slice(0, 2) }
  assert.deepEqual(questionCard(items, [person, group], { taskId: 'b' }), {
    question: 'q',
    row: 'one',
    index: 1,
    folds: [],
  })
  const turn = { kind: 'summary', id: 'turn', items }
  assert.deepEqual(questionCard([turn], [turn], { taskId: 'b' }).folds, ['summary:turn'])
})

test('no card is found for a question answered since, another request, or a thread this conversation does not show', () => {
  const items = [started('start', 't'), asks('q', 't')]
  assert.equal(questionCard(items, items, { taskId: 'other' }), null)
  assert.equal(questionCard(items, items, { taskId: 't', requestId: 'newer' }), null)
  const answered = [started('start', 't'), asks('q', 't', { open: false })]
  assert.equal(questionCard(answered, answered, { taskId: 't' }), null)
  assert.equal(questionCard(items, [person], { taskId: 't' }), null)
})
